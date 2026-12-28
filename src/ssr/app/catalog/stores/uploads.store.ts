import { computed, DOCUMENT, inject, Injectable, signal } from '@angular/core';

import {
    IUploadApi,
    Pace,
    PartQueue,
    QueueState,
    TransferFailure,
    TransferStatus,
    UploadTransfer,
} from '@litline/vitral/transfer';

import { KnownFile, Upload } from '@package';

import { IAlbumDraft } from '../../../../music/album-draft.interface';
import { applyCleaning, NO_CLEANING } from '../../../../music/apply-cleaning.function';
import { toNames } from '../../../../music/clean-songs.function';
import { ICleaning } from '../../../../music/cleaning.interface';
import { inOrder } from '../../../../music/in-order.function';
import { keyOf, looseKeyOf } from '../../../../music/key-of.function';
import { readCover, readFacts } from '../../../../music/read-facts.function';
import { ISongFacts, NO_FACTS } from '../../../../music/song-facts.interface';
import { IProposedAlbum, pickCover, toAlbums } from '../../../../music/to-albums.function';

import { CommonTokens } from '@common/common.tokens';
import { ConnectionService } from '@common/services/connection.service';
import { inLanes } from '@common/functions/in-lanes.function';

import { findMistakes, toCreate } from '../functions/album-form.function';
import { IPicked } from '../functions/pick-files.function';
import { shrinkCover } from '../functions/shrink-cover.function';

import { CatalogStore } from './catalog.store';

/** Connections with Vitral, and files that move at once */
const CONNECTIONS = 4;
const FILES = 4;
/** The most that the API takes each time */
const KNOWN = 100;
/** How often the screen is painted, in ms: the parts say something hundreds of times per second */
const PAINT = 250;

const AUDIO = /\.(aac|aif|aiff|alac|flac|m4a|m4b|mka|mp3|mp4|oga|ogg|opus|wav|weba|wma)$/i;
const IMAGE = /\.(avif|gif|jpe?g|png|webp)$/i;

/** A file on its way, or that is already there */
interface IStoredFile extends IPicked {
    key: string;
    id?: string;
    facts?: ISongFacts;
    transfer?: UploadTransfer;
    /** It arrived with others, and the ones of now do not count it */
    past?: boolean;
    /** What the API said of it before its turn arrived */
    registered?: Promise<Upload>;
}

export interface ICoverChoice {
    /** Its file, and its address in this page */
    key: string;
    url: string;
}

export interface IDraft {
    key: string;
    album: IAlbumDraft;
    cover?: ICoverChoice;
    /** There is already one like it: its songs can go there */
    into?: { id: string; title: string };
    join: boolean;
    saving: boolean;
    /** Why it could not be saved */
    failure?: string;
    /** It was created, and something after it failed */
    savedAs?: string;
}

export interface IFileView {
    status: TransferStatus;
    percent: number;
    failure?: TransferFailure;
}

/**
 * Songs on their way to Vitral, and the records that are proposed with them. They start as soon as they are chosen, and
 * go on while who chose them writes, or looks at another screen
 */
@Injectable({ providedIn: 'root' })
export class UploadsStore {
    private readonly api = inject(CommonTokens.API);
    private readonly catalog = inject(CatalogStore);
    private readonly connection = inject(ConnectionService);
    private readonly window = inject(DOCUMENT).defaultView;

    private readonly files = new Map<string, IStoredFile>();
    private readonly waiting: IStoredFile[] = [];
    private readonly queue = new PartQueue({
        open: () => this.connection.open(),
        onState: (state) => this.state.set(state),
        pace: new Pace(CONNECTIONS),
    });
    private painting?: ReturnType<typeof setTimeout>;
    private count = 0;

    private readonly state = signal<QueueState>('idle');
    private readonly proposed = signal<IDraft[]>([]);
    private readonly looking = signal<{ done: number; total: number } | undefined>(undefined);
    private readonly repeated = signal(0);
    private readonly seen = signal(new Map<string, IFileView>());
    private readonly finished = signal<{ id: string; title: string; published: boolean }[]>([]);

    /** Records to look at before saving them */
    public readonly drafts = this.proposed.asReadonly();
    /** Reading what was chosen: a folder can have thousands of songs */
    public readonly reading = this.looking.asReadonly();
    /** Files that were already in the catalogue */
    public readonly known = this.repeated.asReadonly();
    /** The ones that were saved from this page, the last one first */
    public readonly saved = this.finished.asReadonly();
    public readonly queueState = this.state.asReadonly();
    /** How each file goes, by its key and by its id */
    public readonly views = this.seen.asReadonly();
    /** How everything goes. Nothing when there is nothing left */
    public readonly progress = computed(() => {
        // Only to look again when something has moved
        this.seen();

        const all = [...this.files.values()].flatMap(({ past, transfer }) => (transfer && !past ? [transfer] : []));
        const total = all.reduce((sum, { size }) => sum + size, 0);
        const done = all.reduce((sum, transfer) => sum + bytesOf(transfer), 0);
        const left = all.filter(({ current }) => current !== 'done');

        return left.length
            ? {
                  files: all.length,
                  arrived: all.length - left.length,
                  failed: left.filter(({ current }) => current === 'failed').length,
                  total,
                  done,
                  percent: Math.min(99, Math.floor((done / (total || 1)) * 100)),
              }
            : undefined;
    });

    constructor() {
        // Whoever closes the page can go on later, but it is better not to
        this.window?.addEventListener('beforeunload', (event) => {
            if (this.progress() || this.drafts().length) {
                event.preventDefault();
            }
        });
    }

    /** Uploads what is new, goes on with what was left halfway, and proposes records with the rest */
    public async add(picked: IPicked[]) {
        const music = picked.filter(({ file }) => isAudio(file) || isImage(file));
        const chosen = music.filter((one) => !this.files.has(nameOf(one)));

        this.repeated.set(music.length - chosen.length);
        this.looking.set({ done: 0, total: chosen.length });

        try {
            const known = await this.findKnown(chosen);
            const songs: IStoredFile[] = [];
            const images: IStoredFile[] = [];
            const arrived = new Set<IStoredFile>();

            for (const [index, { file, path }] of chosen.entries()) {
                const { id, state, album } = known.get(index) ?? {};
                const one: IStoredFile = { key: nameOf({ file, path }), file, path, id };

                if (album) {
                    // Its record is already written: it only has to arrive
                    if (state === 'arriving') {
                        this.files.set(one.key, one);
                        this.enqueue(one);
                    } else {
                        this.repeated.update((count) => count + 1);
                    }
                } else {
                    this.files.set(one.key, one);
                    (isAudio(file) ? songs : images).push(one);

                    if (state === 'arrived') {
                        arrived.add(one);
                    }
                }
            }

            await this.read(songs, arrived);
            await this.propose(songs, images);
        } finally {
            this.looking.set(undefined);
        }
    }

    public change(key: string, changes: Partial<IDraft>) {
        this.proposed.update((drafts) => drafts.map((draft) => (draft.key === key ? { ...draft, ...changes } : draft)));
    }

    /** The same cleaning for every record. What each one knows of its own songs stays. Returns how to go back */
    public cleanAll({ rules, replacements }: ICleaning) {
        const artists = this.catalog.artistNames();
        const before = this.proposed().filter(canChange);

        for (const draft of before) {
            const cleaning = { ...NO_CLEANING, ...draft.album.cleaning, rules, replacements };

            this.change(draft.key, { album: applyCleaning(draft.album, cleaning, artists) });
        }

        return () =>
            before
                .filter(({ key }) => this.proposed().some((draft) => draft.key === key && canChange(draft)))
                .forEach(({ key, album }) => this.change(key, { album }));
    }

    public async setCover(key: string, file: File) {
        const path = `${this.find(key)?.album.title ?? ''}`;
        const one = { key: nameOf({ file, path }), file, path };

        this.files.set(one.key, this.files.get(one.key) ?? one);
        this.forgetCover(key);
        this.change(key, { cover: { key: one.key, url: URL.createObjectURL(file) } });
    }

    /** Only one of its songs. What had arrived of it goes away */
    public async removeSong(key: string, song: string) {
        const draft = this.find(key);

        if (draft) {
            const songs = draft.album.songs.filter((one) => one.key !== song);

            if (songs.length) {
                this.change(key, { album: { ...draft.album, songs } });
                await this.drop(song);
            } else {
                await this.discard(key);
            }
        }
    }

    /** One of its songs was of another record. Without songs left, there is nothing to save */
    public moveSong(from: string, song: string, to: string) {
        const [source, target] = [this.find(from), this.find(to)];
        const moved = source?.album.songs.find((one) => one.key === song);

        if (!moved || !target || source === target || !canChange(source!) || !canChange(target)) {
            return;
        }

        const left = source!.album.songs.filter((one) => one !== moved);
        const songs = [...target.album.songs, moved].sort(inOrder);

        this.change(to, { album: { ...target.album, songs } });

        if (left.length) {
            this.change(from, { album: { ...source!.album, songs: left } });

            return;
        }

        if (target.cover) {
            this.forgetCover(from);
        } else {
            this.change(to, { cover: source!.cover });
        }

        this.proposed.update((drafts) => drafts.filter(({ key }) => key !== from));
    }

    public async discard(key: string) {
        const songs = this.find(key)?.album.songs ?? [];

        this.forgetCover(key);
        this.proposed.update((drafts) => drafts.filter((draft) => draft.key !== key));
        await inLanes(songs, (song) => this.drop(song.key));
    }

    /** Creates the record. Its songs do not need to have arrived: when they do, it is published */
    public async save(key: string, publish: boolean): Promise<boolean> {
        const draft = this.find(key);

        if (!draft || draft.saving) {
            return false;
        }

        if (findMistakes(draft.album).length) {
            this.change(key, { failure: 'mistakes' });
            return false;
        }

        this.change(key, { saving: true, failure: undefined });

        try {
            const id = draft.savedAs ?? (await this.create(draft));

            this.change(key, { savedAs: id });
            await this.saveCover(id, draft.cover);

            if (publish) {
                await this.api.catalog.setState(id, 'published');
            }

            this.finished.update((all) => [{ id, title: draft.album.title, published: publish }, ...all]);
            this.forgetCover(key);
            this.proposed.update((drafts) => drafts.filter((one) => one.key !== key));
            // What was written now is suggested to the next one
            void Promise.all([this.catalog.refresh(), this.catalog.loadVocabulary()]).catch(() => {});

            return true;
        } catch (error) {
            this.change(key, { saving: false, failure: (error as { code?: string }).code ?? 'UNKNOWN' });

            return false;
        }
    }

    /** One after another: the first one that fails does not stop the rest */
    public async saveAll(publish: boolean) {
        for (const { key } of this.drafts()) {
            await this.save(key, publish);
        }
    }

    /** The ones that failed, once more */
    public retry() {
        for (const one of this.files.values()) {
            if (one.transfer?.current === 'failed') {
                one.transfer.wait();
                this.waiting.push(one);
            }
        }

        this.next();
    }

    /** The original of a cover, for a record that there is. Returns its id: it arrives later */
    public async uploadCover(file: File, path: string) {
        const one = { key: nameOf({ file, path }), file, path };
        const known = this.files.get(one.key) ?? one;

        this.files.set(known.key, known);

        const id = await this.idOf(known);

        this.enqueue(known);

        return id;
    }

    private find(key: string) {
        return this.proposed().find((draft) => draft.key === key);
    }

    private async create({ album, into, join }: IDraft) {
        const files = album.songs.map(({ key }) => this.files.get(key)!);
        const ids = await inLanes(files, (one) => this.idOf(one));
        const { id } = await this.api.catalog.create(toCreate(album, ids, join ? into?.id : undefined));

        return id;
    }

    private async saveCover(id: string, cover?: ICoverChoice) {
        const one = cover && this.files.get(cover.key);

        if (!one) {
            return;
        }

        // An image that the browser can not open does not stop the music
        const images = await shrinkCover(one.file).catch(() => undefined);

        if (images) {
            await this.api.catalog.setCover(id, { ...images, fileId: await this.idOf(one) });
            this.enqueue(one);
        }
    }

    private forgetCover(key: string) {
        const url = this.find(key)?.cover?.url;

        if (url) {
            URL.revokeObjectURL(url);
            this.change(key, { cover: undefined });
        }
    }

    /** Which ones are already in Surco, by their place in the list */
    private async findKnown(chosen: IPicked[]) {
        const known = new Map<number, KnownFile>();

        for (let start = 0; start < chosen.length; start += KNOWN) {
            const files = chosen.slice(start, start + KNOWN).map(({ file, path }) => ({
                ...{ name: file.name, path, size: file.size, modifiedAt: new Date(file.lastModified).toISOString() },
            }));

            (await this.api.uploads.known(files)).forEach((one) => known.set(start + one.index, one));
        }

        return known;
    }

    /** What they say goes to Vitral with them, so each one starts after it */
    private read(songs: IStoredFile[], arrived: Set<IStoredFile>) {
        this.looking.set({ done: 0, total: songs.length });

        return inLanes(songs, async (song) => {
            // One that can not be read is still a song: its name says something
            song.facts = await readFacts(song.file).catch(() => NO_FACTS);
            this.looking.update((now) => now && { ...now, done: now.done + 1 });

            if (!arrived.has(song)) {
                this.enqueue(song);
            }
        });
    }

    private async propose(songs: IStoredFile[], images: IStoredFile[]) {
        const names = this.catalog.artistNames();
        const called = toNames(names);
        const albums = toAlbums(
            songs.map(({ key, file, path, facts }) => ({ key, name: file.name, path, facts: facts! })),
            names,
        );
        const drafts = await inLanes(albums, async (proposed): Promise<IDraft> => {
            const { folders: _folders, ...album } = proposed;
            // It can say another name of who has it
            const owner = called.get(looseKeyOf(album.artist)) ?? album.artist;
            const into = this.catalog
                .albums()
                .find(
                    ({ title, artist, state }) =>
                        state !== 'trashed' &&
                        keyOf(title) === keyOf(album.title) &&
                        keyOf(artist.name) === keyOf(owner),
                );

            return {
                key: `draft-${this.count++}`,
                album,
                cover: await this.findCover(proposed, images),
                into: into && { id: into.id, title: into.title },
                join: !!into,
                saving: false,
            };
        });

        this.proposed.update((before) => [...before, ...drafts]);
    }

    /** The one of its folder or, without it, the one that is inside of the first song */
    private async findCover({ folders, songs, title }: IProposedAlbum, images: IStoredFile[]) {
        const near = pickCover(
            images.map((one) => ({ one, name: one.file.name, path: one.path })),
            folders,
        )?.one;

        if (near) {
            return { key: near.key, url: URL.createObjectURL(near.file) };
        }

        const [first] = songs.map(({ key }) => this.files.get(key)!);
        const inside = await readCover(first.file).catch(() => undefined);

        if (!inside) {
            return undefined;
        }

        // With the date of the song: choosing it again finds the same file
        const file = new File([inside], `${title || first.file.name}.${inside.type.split('/')[1] ?? 'jpg'}`, {
            type: inside.type,
            lastModified: first.file.lastModified,
        });
        const one = { key: nameOf({ file, path: first.path }), file, path: first.path };

        this.files.set(one.key, one);

        return { key: one.key, url: URL.createObjectURL(file) };
    }

    private async idOf(one: IStoredFile) {
        return (one.id ??= (await this.register(one)).id);
    }

    /** Asks the API for it once, also when its turn arrives meanwhile */
    private register(one: IStoredFile): Promise<Upload> {
        return (one.registered ??= this.api.uploads
            .create({
                name: one.file.name,
                path: one.path,
                size: one.file.size,
                type: one.file.type,
                modifiedAt: new Date(one.file.lastModified).toISOString(),
                metadata: toMetadata(one.facts),
            })
            .then(
                (upload) => {
                    one.id = upload.id;

                    return upload;
                },
                (error) => {
                    one.registered = undefined;
                    throw error;
                },
            ));
    }

    private enqueue(one: IStoredFile) {
        if (one.transfer) {
            return;
        }

        one.transfer = new UploadTransfer(
            { file: one.file, path: one.path, removeLocation: true },
            {
                create: async () => {
                    const upload = await this.register(one);

                    // Its permission is only good for a while: the next time it is another one
                    one.registered = undefined;

                    // The transfer only looks at this
                    return upload as Awaited<ReturnType<IUploadApi['create']>>;
                },
                complete: (id) => this.api.uploads.complete(id) as Promise<never>,
                cancel: (id) => this.api.uploads.cancel(id),
            },
            this.queue,
            (changed) => {
                if (changed) {
                    this.next();
                }

                this.paint();
            },
            () => this.catalog.refreshAlbumSoon(),
        );
        this.waiting.push(one);
        this.next();
    }

    /** The next ones that can start */
    private next() {
        const moving = [...this.files.values()].filter(
            (one) => one.transfer && !this.waiting.includes(one) && isMoving(one.transfer),
        ).length;

        this.waiting.splice(0, Math.max(0, FILES - moving)).forEach(({ transfer }) => void transfer!.start());
        this.paint();
    }

    /** A song that nobody wants: halfway or whole */
    private async drop(key: string) {
        const one = this.files.get(key);

        if (!one) {
            return;
        }

        const arrived = !one.transfer || one.transfer.current === 'done';
        const place = this.waiting.indexOf(one);

        this.files.delete(key);

        if (place >= 0) {
            this.waiting.splice(place, 1);
        }

        one.transfer?.pause();
        // Its id may be on its way
        await one.registered?.catch(() => {});

        if (one.id) {
            await (arrived ? this.api.catalog.deleteFile(one.id) : this.api.uploads.cancel(one.id)).catch(() => {});
        }

        this.next();
    }

    private paint() {
        this.painting ??= setTimeout(() => {
            this.painting = undefined;

            const views = new Map<string, IFileView>();

            for (const { key, id, transfer } of this.files.values()) {
                if (transfer) {
                    const view = viewOf(transfer);

                    views.set(key, view);

                    if (id) {
                        views.set(id, view);
                    }
                }
            }

            this.settle();
            this.seen.set(views);
        }, PAINT);
    }

    /** When there is nothing left, it starts to count again. Only what is still in a draft is needed */
    private settle() {
        const moved = [...this.files.values()].filter(({ transfer }) => transfer);

        if (moved.every(({ transfer }) => transfer!.current === 'done')) {
            const needed = new Set(
                this.proposed().flatMap(({ album, cover }) => [cover?.key, ...album.songs.map(({ key }) => key)]),
            );

            for (const one of moved) {
                one.past = true;

                if (!needed.has(one.key)) {
                    this.files.delete(one.key);
                }
            }
        }
    }
}

/** What was already sent does not change with what is written here */
export const canChange = ({ saving, savedAs }: IDraft) => !saving && !savedAs;
const isAudio = ({ type, name }: File) => type.startsWith('audio/') || AUDIO.test(name);
const isImage = ({ type, name }: File) => type.startsWith('image/') || IMAGE.test(name);
/** The same file, chosen twice, has the same key */
const nameOf = ({ file, path }: IPicked) => JSON.stringify([path, file.name, file.size, file.lastModified]);
const isMoving = ({ current }: UploadTransfer) => ['waiting', 'working', 'finishing'].includes(current);
const bytesOf = (transfer: UploadTransfer) =>
    transfer.current === 'done' ? transfer.size : isMoving(transfer) ? transfer.view.bytes : 0;

/** `view` counts every part: it is slow with thousands of them that have finished */
function viewOf(transfer: UploadTransfer): IFileView {
    if (transfer.current === 'done') {
        return { status: 'done', percent: 100 };
    }

    const { status, failure, bytes, size } = transfer.view;

    return { status, failure, percent: Math.floor((bytes / (size || 1)) * 100) };
}

function toMetadata({ title, artists = [], album, duration }: Partial<ISongFacts> = {}) {
    const short = (text?: string) => text?.slice(0, 300);

    return {
        ...(title && { title: short(title) }),
        ...(artists.length && { artist: short(artists.join(', ')) }),
        ...(album && { album: short(album) }),
        ...(duration && { duration }),
    };
}
