import {
    ConnectionLostError,
    IConnection,
    IPartJob,
    Pace,
    partCount,
    PartError,
    partLength,
    PartQueue,
    QueueState,
} from '@litline/vitral/transfer';

import { TrackDownload } from '@package';

/** Connections of each listener. The transfer service has them counted */
const CONNECTIONS = 4;
/** More than the parts of any song */
const MOST_PARTS = 1_000_000;
/** What can be kept in memory of the songs that come later. The one that plays, and the next one, always are */
const MEMORY = 200 * 1024 * 1024;
/** A permission that is about to end is not of use anymore, in ms */
const MARGIN = 15_000;
/** Until what failed is asked for again, in ms */
const AGAIN = 2000;

type Bytes = Uint8Array<ArrayBuffer>;

interface IWaiting {
    song: string;
    part: number;
    resolve(bytes: Bytes): void;
    reject(error: unknown): void;
}

interface ISong {
    id: string;
    /** Its parts are numbered from here in the queue, which counts how many times each one fails */
    base: number;
    /** Its size is known with the first permission */
    pass?: TrackDownload;
    /** Vitral does not take it anymore */
    old?: boolean;
    asking?: Promise<TrackDownload>;
    failure?: unknown;
    parts: (Bytes | undefined)[];
    /** Parts that are arriving */
    busy: Set<number>;
    have: number;
    /** Where it is being listened to: what comes after it is the first that is needed */
    focus: number;
}

export interface ISongLoaderOptions {
    pass(song: string): Promise<TrackDownload>;
    open(): Promise<IConnection>;
    onState(state: QueueState): void;
    /** ms until what failed is asked for again */
    again?: number;
}

/**
 * Brings the songs, in small parts and by direct connections. What is being heard goes first, and then the whole songs
 * that come later: a phone may stay without network when it changes from one to the next
 */
export class SongLoader implements IPartJob {
    private readonly queue: PartQueue;
    private readonly songs = new Map<string, ISong>();
    /** In the order they will play */
    private wanted: string[] = [];
    private waiting: IWaiting[] = [];
    private readonly running = new Map<number, { song: ISong; part: number }>();
    private bases = 0;

    constructor(private readonly options: ISongLoaderOptions) {
        this.queue = new PartQueue({
            open: () => options.open(),
            onState: (state) => options.onState(state),
            pace: new Pace(CONNECTIONS),
        });
    }

    /** Only these ones are kept, and they are brought whole. The rest is forgotten */
    public want(ids: string[]) {
        this.wanted = [...new Set(ids)];
        this.songs.forEach((_, id) => !this.wanted.includes(id) && this.songs.delete(id));
        this.waiting = this.waiting.filter((one) => {
            const kept = this.songs.has(one.song);

            if (!kept) {
                one.reject(new Error('It is not wanted anymore'));
            }

            return kept;
        });
        this.wanted.forEach((id) => void this.prepare(this.song(id)));
        this.move();
    }

    /** What there is from a byte to the end of its part. Without bytes, it is after the end */
    public async read(id: string, from: number): Promise<{ bytes?: Bytes; size: number; type: string }> {
        const song = this.song(id);
        const { size, type, partSize } = await this.passOf(song);

        if (from >= size) {
            return { size, type };
        }

        const part = Math.floor(from / partSize);
        song.focus = part;
        const bytes = song.parts[part] ?? (await this.wait(song, part));

        return { size, type, bytes: bytes.slice(from - part * partSize) };
    }

    /** All of it, for when it can not be given by pieces */
    public async whole(id: string): Promise<Blob> {
        const song = this.song(id);
        const { size, type, partSize } = await this.passOf(song);
        const parts = Array.from(
            { length: partCount(size, partSize) },
            (_, part) => song.parts[part] ?? this.wait(song, part),
        );

        return new Blob(await Promise.all(parts), { type });
    }

    /** Which part of a song is here, from one place on. Both from 0 to 1 */
    public reach(id: string, from: number): number {
        const { pass, parts } = this.songs.get(id) ?? {};

        if (!pass || !parts) {
            return from;
        }

        const total = partCount(pass.size, pass.partSize);
        let part = Math.min(total - 1, Math.floor(from * total));

        while (part < total && parts[part]) {
            part++;
        }

        return Math.max(from, part / total);
    }

    /** Why it can not be listened to: it is not there, or there is no permission */
    public failureOf(id: string) {
        return this.songs.get(id)?.failure;
    }

    /** The network came back */
    public wake() {
        this.queue.wake();
    }

    // What the queue of Vitral asks for

    public get left() {
        const urgent = this.waiting.filter(({ song, part }) => !this.songs.get(song)?.busy.has(part)).length;
        const rest = this.toBring().reduce(
            (sum, { pass, have, busy }) => sum + partCount(pass!.size, pass!.partSize) - have - busy.size,
            0,
        );

        return urgent + Math.max(0, rest - urgent);
    }

    public next() {
        const urgent = this.waiting.find(({ song, part }) => !this.songs.get(song)?.busy.has(part));

        if (urgent) {
            return this.take(this.songs.get(urgent.song)!, urgent.part);
        }

        for (const song of this.toBring()) {
            const total = partCount(song.pass!.size, song.pass!.partSize);

            for (let step = 0; step < total; step++) {
                const part = (song.focus + step) % total;

                if (!song.parts[part] && !song.busy.has(part)) {
                    return this.take(song, part);
                }
            }
        }

        return undefined;
    }

    public giveBack(id: number) {
        const { song, part } = this.running.get(id) ?? {};

        this.running.delete(id);
        song?.busy.delete(part!);
    }

    public async run(id: number, connection: IConnection) {
        const { song, part } = this.running.get(id)!;
        let bytes: Bytes;

        try {
            const { token, size, partSize } = await this.passOf(song);

            bytes = await connection.get(
                { token, part, onBytes: (count) => this.queue.count(count) },
                partLength(size, partSize, part),
            );
        } catch (error) {
            const { code, status } = error as { code?: string; status?: number };

            // It is not there, or not for this person. The other songs are not to blame
            if (code === 'NOT_FOUND' || (status && status < 500)) {
                this.giveBack(id);
                this.refuse(song, error);
                this.move();
                return;
            }

            if (error instanceof ConnectionLostError || error instanceof PartError) {
                if (code === 'FORBIDDEN') {
                    song.old = true;
                }

                throw error;
            }

            // The permission could not be asked for: Surco is not there now
            await new Promise((resolve) => setTimeout(resolve, this.options.again ?? AGAIN));
            this.giveBack(id);
            return;
        }

        this.running.delete(id);
        song.busy.delete(part);

        if (!song.parts[part]) {
            song.parts[part] = bytes;
            song.have++;
        }

        this.waiting = this.waiting.filter((one) => {
            const mine = one.song === song.id && one.part === part;

            if (mine) {
                one.resolve(bytes);
            }

            return !mine;
        });
        this.move();
    }

    /** The next try asks for another permission */
    public async renew() {
        // Nothing to wait for
    }

    /** Too many times. Whoever waits is told, and what is missing is tried again in a moment */
    public fail(error: unknown) {
        const waiting = this.waiting;

        this.waiting = [];
        this.running.clear();
        this.songs.forEach(({ busy }) => busy.clear());
        waiting.forEach(({ reject }) => reject(error));

        const { status } = error as { status?: number };

        if (status === 401 || status === 403) {
            // The session is over. If it comes back, there will be another permission
            this.songs.forEach((song) => Object.assign(song, { failure: error, old: true }));
        } else {
            setTimeout(() => this.move(), this.options.again ?? AGAIN);
        }
    }

    private song(id: string) {
        let song = this.songs.get(id);

        if (!song) {
            song = { id, base: this.bases++ * MOST_PARTS, parts: [], busy: new Set(), have: 0, focus: 0 };
            this.songs.set(id, song);
        }

        return song;
    }

    private wait(song: ISong, part: number) {
        // Something else was put to play while it asked for the permission
        if (this.songs.get(song.id) !== song) {
            throw new Error('It is not wanted anymore');
        }

        return new Promise<Bytes>((resolve, reject) => {
            this.waiting.push({ song: song.id, part, resolve, reject });
            this.move();
            // Somebody is listening to silence
            this.queue.wake();
        });
    }

    private take(song: ISong, part: number) {
        song.busy.add(part);
        this.running.set(song.base + part, { song, part });

        return song.base + part;
    }

    /** Connections are only open while there is something to bring */
    private move() {
        if (this.left || this.running.size) {
            this.queue.add(this);
        } else {
            this.queue.finish(this);
        }
    }

    /** The ones that are not whole yet, with room for them */
    private toBring() {
        let bytes = 0;

        return this.wanted
            .map((id) => this.song(id))
            .filter(({ pass, failure }, index) => {
                bytes += pass?.size ?? 0;

                return pass && !failure && (index < 2 || bytes <= MEMORY);
            })
            .filter(({ pass, have }) => have < partCount(pass!.size, pass!.partSize));
    }

    /** Its size, to begin to bring it. Without network it goes on trying, while it is wanted */
    private async prepare(song: ISong) {
        try {
            await this.passOf(song);
            this.move();
        } catch {
            if (!song.failure && this.songs.get(song.id) === song) {
                setTimeout(() => this.songs.get(song.id) === song && void this.prepare(song), this.options.again ?? AGAIN);
            }
        }
    }

    private async passOf(song: ISong): Promise<TrackDownload> {
        if (song.pass && !song.old && Date.parse(song.pass.expiresAt) - Date.now() > MARGIN) {
            return song.pass;
        }

        song.asking ??= this.options.pass(song.id).finally(() => (song.asking = undefined));

        try {
            song.pass = await song.asking;
            song.failure = undefined;
            song.old = false;

            return song.pass;
        } catch (error) {
            const { status } = error as { status?: number };

            // Neither Surco nor Vitral being down says anything about the song
            if (status && status < 500) {
                song.failure = error;
            }

            throw error;
        }
    }

    private refuse(song: ISong, error: unknown) {
        song.failure = error;
        this.waiting = this.waiting.filter((one) => {
            if (one.song === song.id) {
                one.reject(error);
            }

            return one.song !== song.id;
        });
    }
}
