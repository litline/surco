import { DOCUMENT } from '@angular/common';
import { afterNextRender, computed, inject, Injectable, InjectionToken, signal } from '@angular/core';

import { Me, Song } from '@package';

import { KeptCovers } from './classes/kept-covers.class';
import { Records } from './classes/records.class';
import { SongFiles } from './classes/song-files.class';
import { idOf, onlyWith, songsOf } from './functions/songs-of.function';
import { Bytes, Downloadable, ICollection, IKeptSong, ILocalSong, IOwner, ISongFile } from './interfaces/device.interface';

export interface IDeviceParts {
    records: Pick<Records, keyof Records>;
    files: Pick<SongFiles, keyof SongFiles>;
    covers: Pick<KeptCovers, keyof KeptCovers>;
}

/** Nothing in the server, nor in a browser that can not do it: there, everything comes from the network */
export const DEVICE_PARTS = new InjectionToken<IDeviceParts | undefined>('DEVICE_PARTS', {
    providedIn: 'root',
    factory: () =>
        typeof indexedDB !== 'undefined' &&
        typeof caches !== 'undefined' &&
        typeof navigator.storage?.getDirectory === 'function' &&
        crypto.subtle
            ? {
                  records: new Records(),
                  files: new SongFiles(() => navigator.storage.getDirectory()),
                  covers: new KeptCovers(),
              }
            : undefined,
});

const OWNER = 'owner';
const DAY = 24 * 60 * 60_000;
/** Without connecting. After this it does not open until Surco says again that this person can listen */
const TRUST = 30 * DAY;
export const DEFAULT_LIMIT = 500_000_000;
/** Written before beginning to erase, to finish it later if the browser is closed in the middle */
const ERASING = 'surco-erasing';

/**
 * What this device keeps, encrypted: what somebody asked to have without network, and what was listened to. It belongs
 * to one person, and goes away with it
 */
@Injectable({ providedIn: 'root' })
export class DeviceStore {
    private readonly parts = inject(DEVICE_PARTS);
    private readonly storage = inject(DOCUMENT).defaultView?.localStorage;
    /** The other tabs have the same files */
    private readonly tabs =
        this.parts && typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel('surco-device') : undefined;
    /** Whose it is changes one step at a time */
    private turn: Promise<unknown> = Promise.resolve();
    /** What is known of the songs that will arrive now */
    private met = new Map<string, Song>();
    /** Each change here, to notice the ones that happen while it reads */
    private changes = 0;
    private tidy = false;

    private readonly owner = signal<IOwner | undefined>(undefined);
    private readonly songs = signal<ReadonlyMap<string, IKeptSong>>(new Map());
    private readonly asked = signal<ICollection[]>([]);
    private readonly broken = signal(false);
    private readonly noRoom = signal(false);

    /** It can keep something */
    public readonly ready = computed(() => !!this.owner() && !this.broken());
    /** This browser does not let keep anything */
    public readonly unable = this.broken.asReadonly();
    /** The last ones first */
    public readonly collections = this.asked.asReadonly();
    public readonly kept = this.songs.asReadonly();
    /** It could not write what somebody asked for */
    public readonly full = this.noRoom.asReadonly();
    public readonly limit = computed(() => this.owner()?.limit ?? DEFAULT_LIMIT);
    /** The songs of what somebody asked for, once each one */
    public readonly wanted = computed(
        () =>
            new Map(
                this.asked()
                    .flatMap(songsOf)
                    .map((song) => [song.id, song]),
            ),
    );
    /** What was listened to and nobody asked to keep. The last ones first */
    public readonly cached = computed(() =>
        [...this.songs().values()].filter(({ id }) => !this.wanted().has(id)).sort((a, b) => b.usedAt - a.usedAt),
    );
    public readonly used = computed(() => {
        const cached = sum(this.cached());

        return { cached, downloaded: sum([...this.songs().values()]) - cached };
    });

    constructor() {
        if (!this.parts) {
            // In the browser, and not before it shows the same as the server
            afterNextRender(() => this.broken.set(true));
        }

        this.tabs?.addEventListener('message', () => void this.inTurn(() => this.read()));
    }

    /** Asked for, and already here */
    public isDownloaded(id: string) {
        return this.songs().has(id) && this.wanted().has(id);
    }

    public has(id: string) {
        return this.songs().has(id);
    }

    public find(id: string) {
        return this.asked().find((one) => one.id === id);
    }

    // Whose it is

    /** Surco has said that this person can listen. What another one left is erased */
    public enter({ id, name, email }: Me): Promise<void> {
        return this.inTurn(async ({ records, files }) => {
            const before = await records.get<IOwner>('device', OWNER);

            if (before && before.person.id !== id) {
                await this.erase();
            }

            const known = before?.person.id === id ? before : undefined;

            await records.put('device', OWNER, {
                key: known?.key ?? (await files.newKey()),
                limit: known?.limit ?? DEFAULT_LIMIT,
                person: { id, name, ...(email && { email }) },
                seenAt: Date.now(),
            } satisfies IOwner);
            await this.read();
            this.tell();

            if (!this.tidy) {
                this.tidy = true;
                await files.keepOnly([...this.songs().keys()]);
            }
        });
    }

    /** Surco does not answer: who can listen to what there is here, if somebody can */
    public last(): Promise<Me | undefined> {
        return this.inTurn(async () => {
            await this.read();
            const { person } = this.owner() ?? {};

            return person && { ...person, permissions: ['use' as const] };
        });
    }

    /** It has read what there is. Screens do not need it: they change by themselves */
    public async known(): Promise<void> {
        await this.turn;
    }

    /** The session has ended. It opens when the same person enters again, if it does not take too long */
    public close(): Promise<void> {
        return this.inTurn(async ({ records }) => {
            const owner = await records.get<IOwner>('device', OWNER);

            if (owner && Date.now() - owner.seenAt > TRUST) {
                await this.erase();
            } else if (owner && !owner.closed) {
                await records.put('device', OWNER, { ...owner, closed: true } satisfies IOwner);
            }

            await this.read();
            this.tell();
        });
    }

    /** This person leaves, or can not listen anymore: nothing stays */
    public async wipe() {
        if (this.parts) {
            // Now, and not in its turn: from here on it will be erased, even if somebody closes the browser
            this.storage?.setItem(ERASING, 'yes');
            await this.inTurn(() => this.read());
            this.tell();
        }
    }

    // What there is

    /** What will be kept if it arrives. Only what is playing and what comes later */
    public meet(songs: Song[]) {
        this.met = new Map(songs.map((song) => [song.id, song]));
    }

    /** To play it from here */
    public async open(id: string): Promise<ILocalSong | undefined> {
        const local = await this.peek(id);
        const song = this.songs().get(id);

        if (local && song) {
            void this.write({ ...song, usedAt: Date.now() });
        }

        return local;
    }

    /** To give it to another device: here nobody has listened to it */
    public async peek(id: string): Promise<ILocalSong | undefined> {
        await this.turn;
        const owner = this.owner();
        const song = this.songs().get(id);

        if (!this.parts || !owner || !song) {
            return undefined;
        }

        try {
            const part = await this.parts.files.open(owner.key, id, song);

            return { size: song.size, type: song.type, partSize: song.partSize, part };
        } catch {
            await this.forget([id]);

            return undefined;
        }
    }

    /** A song that has just arrived. It stays if somebody asked for it, or if there is room for what is listened to */
    public async keep(id: string, { size, type, partSize }: ISongFile, parts: Bytes[]) {
        await this.turn;
        const owner = this.owner();
        const asked = this.wanted().get(id);
        const song = asked ?? this.met.get(id);

        if (!this.parts || !owner || !song || this.has(id) || (!asked && size > this.limit())) {
            return;
        }

        const file = { size, type, partSize };
        const write = () => this.parts!.files.write(owner.key, id, file, parts);

        try {
            await write().catch(async (error: unknown) => {
                // What nobody asked for leaves its place
                if (!asked || !this.cached().length) {
                    throw error;
                }

                await this.shrink(Math.max(0, this.used().cached - size));
                await write();
            });
        } catch {
            this.noRoom.set(!!asked || this.noRoom());

            return;
        }

        // Somebody left meanwhile
        if (this.owner()?.key !== owner.key) {
            await this.parts.files.delete([id]);

            return;
        }

        await this.write({ id, ...file, song, usedAt: Date.now() });
        await this.shrink(this.limit());
        this.tell();
        void this.keepCovers();
    }

    /** They are not here anymore: retired, or damaged. What was asked for goes on being asked for */
    public async forget(ids: string[]) {
        const here = ids.filter((id) => this.songs().has(id));

        if (!this.parts || !here.length) {
            return;
        }

        this.changes++;
        this.songs.update((songs) => new Map([...songs].filter(([id]) => !here.includes(id))));
        await this.parts.records.delete('songs', here);
        await this.parts.files.delete(here);
        this.noRoom.set(false);
    }

    // What somebody asks for

    public async ask(what: Downloadable) {
        if (!this.ready()) {
            return;
        }

        const now = Date.now();
        const id = idOf(what);

        this.noRoom.set(false);
        await this.put({ addedAt: this.find(id)?.addedAt ?? now, ...what, id, checkedAt: now });
        void this.keepCovers();
    }

    /** With its songs, except the ones that are also in something else */
    public async leave(id: string) {
        const songs = this.find(id);

        if (songs) {
            await this.remove(id);
            await this.forget(songsOf(songs).flatMap((song) => (this.wanted().has(song.id) ? [] : [song.id])));
            this.tell();
            void this.keepCovers();
        }
    }

    /** Nothing stays, and this person goes on listening */
    public async leaveAll() {
        for (const { id } of this.asked()) {
            await this.remove(id);
        }

        await this.emptyCache();
    }

    /** Of these songs, only the published ones can still be listened to, as they are now. The others go */
    public async update(ids: string[], published: Song[]) {
        const now = new Map(published.map((song) => [song.id, song]));
        const gone = new Set(ids.filter((id) => !now.has(id)));

        for (const one of this.asked()) {
            const left = onlyWith(one, gone, now);

            await (left ? this.put({ ...one, ...left } as ICollection) : this.remove(one.id));
        }

        await this.forget([...gone]);
        await Promise.all(
            [...this.songs().values()].map((kept) => this.write({ ...kept, song: now.get(kept.id) ?? kept.song })),
        );
        this.tell();
        void this.keepCovers();
    }

    public async setLimit(limit: number) {
        const owner = this.owner();

        if (this.parts && owner) {
            await this.parts.records.put('device', OWNER, { ...owner, limit } satisfies IOwner);
            this.owner.set({ ...owner, limit });
            await this.shrink(limit);
            this.tell();
        }
    }

    public async emptyCache() {
        await this.shrink(0);
        this.tell();
        void this.keepCovers();
    }

    // Inside

    /** The oldest ones of what nobody asked for */
    private async shrink(limit: number) {
        const songs = [...this.cached()];
        const out: string[] = [];

        for (let left = sum(songs); left > limit; ) {
            const { id, size } = songs.pop()!;

            out.push(id);
            left -= size;
        }

        await this.forget(out);
    }

    private async write(song: IKeptSong) {
        this.changes++;
        this.songs.update((songs) => new Map(songs).set(song.id, song));
        await this.parts!.records.put('songs', song.id, song);
    }

    private async put(one: ICollection) {
        this.changes++;
        this.asked.update((all) => newestFirst([...all.filter(({ id }) => id !== one.id), one]));
        await this.parts!.records.put('collections', one.id, one);
    }

    private async remove(id: string) {
        this.changes++;
        this.asked.update((all) => all.filter((one) => one.id !== id));
        await this.parts!.records.delete('collections', [id]);
    }

    /** What is written, for who can see it. Always in its turn */
    private async read(): Promise<void> {
        const { records } = this.parts!;
        const { changes } = this;

        if (this.storage?.getItem(ERASING)) {
            await this.erase();
        }

        const owner = await records.get<IOwner>('device', OWNER);
        const open = owner && !owner.closed && Date.now() - owner.seenAt < TRUST ? owner : undefined;
        const [songs, collections] = open
            ? await Promise.all([records.all<IKeptSong>('songs'), records.all<ICollection>('collections')])
            : [[], []];

        // A song arrived, or somebody pressed something. It is written already
        if (this.changes !== changes) {
            return this.read();
        }

        this.songs.set(new Map(songs.map((song) => [song.id, song])));
        this.asked.set(newestFirst(collections));
        this.owner.set(open);
    }

    /** The key goes first, with everything that is known: without it, the files can not be read */
    private async erase() {
        const { records, files, covers } = this.parts!;

        this.owner.set(undefined);
        this.met.clear();
        this.noRoom.set(false);
        await records.clear();
        await files.keepOnly([]);
        await covers.clear();
        Object.keys(this.storage ?? {})
            .filter((key) => /^surco-(mine|queue)-/.test(key))
            .forEach((key) => this.storage!.removeItem(key));
        this.storage?.removeItem(ERASING);
    }

    private keepCovers() {
        const songs = [...this.songs().values()].map(({ song }) => song.album.coverId);
        const asked = this.asked().map(({ kind, detail }) => (kind === 'song' ? detail.album.coverId : detail.coverId));

        return this.parts!.covers.keepOnly([...new Set([...songs, ...asked])].filter((id) => id !== undefined)).catch(
            () => {},
        );
    }

    private tell() {
        this.tabs?.postMessage('changed');
    }

    /** A browser that does not let write anything (a private window) works as if it could not keep */
    private inTurn<T>(work: (parts: IDeviceParts) => Promise<T>): Promise<T | undefined> {
        const { parts } = this;

        if (!parts) {
            return Promise.resolve(undefined);
        }

        const done = this.turn.then(() => work(parts)).catch(() => void this.broken.set(true));

        this.turn = done;

        return done as Promise<T | undefined>;
    }
}

const sum = (songs: { size: number }[]) => songs.reduce((all, { size }) => all + size, 0);
const newestFirst = (all: ICollection[]) => all.sort((a, b) => b.addedAt - a.addedAt);
