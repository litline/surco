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

import { ILocalSong, ISongFile } from '../device/interfaces/device.interface';
import { ISongGiver } from '../sharing/interfaces/sharing.interface';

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
/** Songs that other devices are giving at once: this one, and the next one */
const HELPERS = 2;
/** ms that somebody waits for a device. After this, the server gives that part too */
const HURRY = 700;

type Bytes = Uint8Array<ArrayBuffer>;

interface IWaiting {
    song: string;
    part: number;
    since: number;
    resolve(bytes: Bytes): void;
    reject(error: unknown): void;
}

interface ISong {
    id: string;
    /** The one of this device, once it has been looked for */
    looking?: Promise<ILocalSong | undefined>;
    local?: ILocalSong;
    /** It has arrived whole, and it is being kept */
    keeping?: boolean;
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
    /** Another device has it. The server only gives what can not wait */
    help?: 'asked' | 'given' | 'none';
    giver?: ISongGiver;
    /** Some of it came from another device */
    helped?: boolean;
    /** It has been said what it is */
    vouched?: boolean;
    /** Where it is being listened to: what comes after it is the first that is needed */
    focus: number;
}

export interface ISongLoaderOptions {
    pass(song: string): Promise<TrackDownload>;
    open(): Promise<IConnection>;
    onState(state: QueueState): void;
    /** The one that is kept in this device */
    find?(song: string): Promise<ILocalSong | undefined>;
    /** One that has arrived whole */
    keep?(song: string, file: ISongFile, parts: Bytes[]): Promise<void>;
    /** Whether another device could give it, and the one that does */
    helps?(pass: TrackDownload): boolean;
    help?(song: string, pass: TrackDownload): Promise<ISongGiver | undefined>;
    /** Bytes that have arrived, and through where. Without connection, another device gave them */
    arrived?(bytes: number, connection?: IConnection): void;
    /** All of it has come from the server */
    whole?(song: string, pass: TrackDownload, parts: Bytes[]): void;
    /** It is not there, or not for this person. Nobody may be waiting for it */
    refused?(song: string, error: unknown): void;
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
    /** To keep them in this device, when there is nothing to bring to play */
    private aside: string[] = [];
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

    /** The ones that will play. They are brought whole, and the ones of before are forgotten */
    public want(ids: string[]) {
        this.wanted = [...new Set(ids)];
        this.settle();
    }

    /** The ones to keep in this device. They wait for the ones that will play */
    public bring(ids: string[]) {
        this.aside = [...new Set(ids)];
        this.settle();
        // One that played before anybody asked for it
        this.aside.forEach((id) => void this.keep(this.song(id)));
    }

    private settle() {
        const all = new Set([...this.wanted, ...this.aside]);

        this.songs.forEach((song, id) => {
            if (!all.has(id)) {
                this.songs.delete(id);
                song.giver?.close();
            }
        });
        this.waiting = this.waiting.filter((one) => {
            const kept = this.songs.has(one.song);

            if (!kept) {
                one.reject(new Error('It is not wanted anymore'));
            }

            return kept;
        });
        all.forEach((id) => void this.prepare(this.song(id)));
        this.move();
    }

    /** What there is from a byte to the end of its part. Without bytes, it is after the end */
    public async read(id: string, from: number): Promise<{ bytes?: Bytes; size: number; type: string }> {
        const song = this.song(id);
        const { size, type, partSize } = (await this.look(song)) ?? (await this.passOf(song));

        if (from >= size) {
            return { size, type };
        }

        const part = Math.floor(from / partSize);
        const kept = await this.kept(song, part);

        if (kept) {
            return { size, type, bytes: kept.slice(from - part * partSize) };
        }

        await this.passOf(song);
        song.focus = part;
        const bytes = song.parts[part] ?? (await this.wait(song, part));

        return { size, type, bytes: bytes.slice(from - part * partSize) };
    }

    /** All of it, for when it can not be given by pieces */
    public async whole(id: string): Promise<Blob> {
        const song = this.song(id);
        const { size, type, partSize } = (await this.look(song)) ?? (await this.passOf(song));
        const parts = Array.from({ length: partCount(size, partSize) }, async (_, part) => {
            const kept = await this.kept(song, part);

            if (kept) {
                return kept;
            }

            await this.passOf(song);

            return song.parts[part] ?? this.wait(song, part);
        });

        return new Blob(await Promise.all(parts), { type });
    }

    /** Which part of a song is here, from one place on. Both from 0 to 1 */
    public reach(id: string, from: number): number {
        const { pass, parts, local } = this.songs.get(id) ?? {};

        if (local) {
            return 1;
        }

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
        const urgent = this.urgent().length;
        const rest = this.fromServer().reduce(
            (sum, { pass, have, busy }) => sum + partCount(pass!.size, pass!.partSize) - have - busy.size,
            0,
        );

        return urgent + Math.max(0, rest - urgent);
    }

    public next() {
        const [urgent] = this.urgent();

        if (urgent) {
            return this.take(this.songs.get(urgent.song)!, urgent.part);
        }

        for (const song of this.fromServer()) {
            const part = this.missing(song);

            if (part !== undefined) {
                return this.take(song, part);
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
        this.options.arrived?.(bytes.length, connection);
        this.arrive(song, part, bytes);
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

    private arrive(song: ISong, part: number, bytes: Bytes) {
        // The server and another device may have given the same one
        if (!song.parts[part]) {
            song.parts[part] = bytes;
            song.have++;
            void this.keep(song);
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

    // What other devices give

    /** Asks for the ones that are missing, in order, while there is somebody free to give */
    private askHelp() {
        const { helps, help } = this.options;
        const songs = this.toBring();

        songs.forEach((song) => {
            song.help ??= helps?.(song.pass!) ? 'asked' : 'none';
        });

        let free = HELPERS - [...this.songs.values()].filter(({ giver, help }) => giver || help === 'given').length;

        for (const song of songs) {
            if (free > 0 && song.help === 'asked') {
                free--;
                song.help = 'given';
                void this.takeFrom(song, help!(song.id, song.pass!));
            }
        }
    }

    /** One part after the other. What it does not give, the server does */
    private async takeFrom(song: ISong, asking: Promise<ISongGiver | undefined>) {
        const wanted = () => this.songs.get(song.id) === song;

        try {
            const giver = await asking;

            song.giver = giver;

            for (let part = this.wish(song); giver && wanted() && part !== undefined; part = this.wish(song)) {
                const bytes = await giver.get(part);

                song.helped = true;
                this.options.arrived?.(bytes.length);
                this.arrive(song, part, bytes);
            }
        } catch {
            // It left, it was too slow, or it was not what it said
        } finally {
            song.giver?.close();
            song.giver = undefined;
            song.help = 'none';

            if (wanted()) {
                this.move();
            }
        }
    }

    /** What somebody waits for, or what comes next */
    private wish(song: ISong) {
        const urgent = this.waiting.find((one) => one.song === song.id && !song.busy.has(one.part));

        return urgent?.part ?? this.missing(song);
    }

    /** From where it is being listened to */
    private missing({ pass, parts, busy, focus }: ISong) {
        const total = partCount(pass!.size, pass!.partSize);

        for (let step = 0; step < total; step++) {
            const part = (focus + step) % total;

            if (!parts[part] && !busy.has(part)) {
                return part;
            }
        }

        return undefined;
    }

    /** What the server has to give now, because somebody waits for it. A device that is giving has a moment to do it */
    private urgent() {
        return this.waiting.filter(({ song: id, part, since }) => {
            const song = this.songs.get(id);

            return !song?.busy.has(part) && (!song?.giver || Date.now() - since >= HURRY);
        });
    }

    /** The ones that no other device is going to give */
    private fromServer() {
        return this.toBring().filter(({ help }) => help !== 'asked' && help !== 'given');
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
            this.waiting.push({ song: song.id, part, since: Date.now(), resolve, reject });
            this.move();

            if (song.giver) {
                setTimeout(() => this.move(), HURRY);
            }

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
        this.askHelp();

        if (this.left || this.running.size) {
            this.queue.add(this);
        } else {
            this.queue.finish(this);
        }
    }

    /** The ones that are not whole yet, with room for them */
    private toBring() {
        let bytes = 0;

        return [...new Set([...this.wanted, ...this.aside])]
            .map((id) => this.song(id))
            .filter(({ pass, local, failure }, index) => {
                bytes += pass?.size ?? 0;

                return pass && !local && !failure && (index < 2 || bytes <= MEMORY);
            })
            .filter(({ pass, have }) => have < partCount(pass!.size, pass!.partSize));
    }

    /** Its size, to begin to bring it. Without network it goes on trying, while it is wanted */
    private async prepare(song: ISong) {
        try {
            if (!(await this.look(song))) {
                await this.passOf(song);
            }

            this.move();
        } catch {
            if (!song.failure && this.songs.get(song.id) === song) {
                setTimeout(() => this.songs.get(song.id) === song && void this.prepare(song), this.options.again ?? AGAIN);
            }
        }
    }

    /** The device is asked once. It has it whole, or it does not have it */
    private look(song: ISong) {
        song.looking ??= (this.options.find?.(song.id) ?? Promise.resolve(undefined)).then(
            (local) => (song.local = local),
            () => undefined,
        );

        return song.looking;
    }

    private async kept(song: ISong, part: number) {
        try {
            return await song.local?.part(part);
        } catch {
            // Damaged, or it has just been erased. From here on it comes from the network
            song.local = undefined;
            song.looking = Promise.resolve(undefined);

            return undefined;
        }
    }

    private async keep(song: ISong) {
        const { id, pass, parts, have, keeping } = song;

        if (pass && !keeping && have === partCount(pass.size, pass.partSize)) {
            song.keeping = true;

            if (!song.helped && !song.vouched) {
                song.vouched = true;
                this.options.whole?.(id, pass, parts as Bytes[]);
            }

            await this.options.keep?.(id, pass, parts as Bytes[]);
            song.keeping = false;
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
                this.options.refused?.(song.id, error);
            }

            throw error;
        }
    }

    private refuse(song: ISong, error: unknown) {
        song.failure = error;
        this.options.refused?.(song.id, error);
        this.waiting = this.waiting.filter((one) => {
            if (one.song === song.id) {
                one.reject(error);
            }

            return one.song !== song.id;
        });
    }
}
