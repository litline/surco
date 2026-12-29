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

import { Homonyms, KnownFile, Upload } from '@package';

import { IAlbumDraft } from '../../../../music/album-draft.interface';
import { applyCleaning, NO_CLEANING } from '../../../../music/apply-cleaning.function';
import { chooseArtist } from '../../../../music/choose-artist.function';
import { ICleaning } from '../../../../music/cleaning.interface';
import { renameArtist, setWord } from '../../../../music/change-songs.function';
import { joinAlbums } from '../../../../music/find-pieces.function';
import { inOrder } from '../../../../music/in-order.function';
import { keyOf } from '../../../../music/key-of.function';
import { readCover, readFacts } from '../../../../music/read-facts.function';
import { isAudio, isImage, isWanted } from '../../../../music/is-music.function';
import { openZips } from '../../../../music/open-zips.function';
import { ISongFacts, NO_FACTS } from '../../../../music/song-facts.interface';
import { imagesOf, repeatedPrints, sortCovers } from '../../../../music/pick-cover.function';
import { labelOf } from '../../../../music/label-of.function';
import { uniqueNames } from '../../../../music/split-artists.function';
import { IProposedAlbum, toAlbums } from '../../../../music/to-albums.function';
import { VARIOUS_ARTISTS } from '../../../../music/various-artists.const';
import { toMetadata } from '../../../../music/to-metadata.function';

import { CommonTokens } from '@common/common.tokens';
import { ConnectionService } from '@common/services/connection.service';
import { inLanes } from '@common/functions/in-lanes.function';

import { findMistakes, toCreate } from '../functions/album-form.function';
import { checkDrafts } from '../functions/check-drafts.function';
import { measureImage } from '../functions/measure-image.function';
import { IPicked } from '../functions/pick-files.function';
import { shrinkCover } from '../functions/shrink-cover.function';

import { CatalogStore } from './catalog.store';

/** Connections with Vitral, and files that move at once */
const CONNECTIONS = 4;
const FILES = 4;
/** The most that the API takes each time */
const KNOWN = 100;
const ASKED = 50;
const ASKED_SONGS = 5;
/** How often the screen is painted, in ms: the parts say something hundreds of times per second */
const PAINT = 250;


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
    name: string;
    /** The folder where it was */
    path: string;
    /** It came inside of the first song */
    inside?: boolean;
    width: number;
    height: number;
    print?: string;
    /** Nobody has to look at it to choose it */
    sure: boolean;
    /** The same one is in other records: it is of the program that made them */
    icon?: boolean;
}

/** What is put in several records at once */
export interface IChanges {
    artist?: string;
    /** Whoever changes it has said who it is, and not only its name */
    sure?: boolean;
    genres: string[];
    tags: string[];
}

const KINDS = ['genres', 'moods', 'tags'] as const;

export interface IDraft {
    key: string;
    album: IAlbumDraft;
    /** Where its songs were */
    folders: string[];
    cover?: ICoverChoice;
    /** All the images that were found, the best one first. The chosen one is one of them */
    covers: ICoverChoice[];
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
    private readonly zip = signal<string | undefined>(undefined);
    private readonly unopened = signal<string[]>([]);

    /** Records to look at before saving them */
    public readonly drafts = this.proposed.asReadonly();
    /** Reading what was chosen: a folder can have thousands of songs */
    public readonly reading = this.looking.asReadonly();
    /** The zip that is being opened */
    public readonly opening = this.zip.asReadonly();
    /** Zips that could not be opened */
    public readonly broken = this.unopened.asReadonly();
    /** What there is to look at in each one, and the ones that seem to be the same record */
    public readonly review = computed(() => checkDrafts(this.proposed().filter(canChange), this.catalog.people()));
    /** What is written in the ones that are not saved yet, to suggest it in the rest */
    public readonly words = computed(() => {
        const albums = this.proposed().map(({ album }) => album);
        const songs = albums.flatMap((album) => album.songs);

        return {
            artists: uniqueNames(albums.map(({ artist }) => artist)),
            ...(Object.fromEntries(KINDS.map((kind) => [kind, uniqueNames(songs.flatMap((song) => song[kind]))])) as Record<
                (typeof KINDS)[number],
                string[]
            >),
        };
    });
    /** Files that were already in the catalogue */
    public readonly known = this.repeated.asReadonly();
    /** The ones that were saved from this page, the last one first. `seen`, once people can listen to it */
    public readonly saved = computed(() => {
        const states = new Map(this.catalog.albums().map(({ id, state }) => [id, state]));

        return this.finished().map((one) => ({ ...one, seen: states.get(one.id) === 'published' }));
    });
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
        const { files, broken } = await openZips(picked, isWanted, (name) => this.zip.set(name)).finally(() =>
            this.zip.set(undefined),
        );

        this.unopened.set(broken);

        const music = files.filter(({ file }) => isAudio(file) || isImage(file));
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
            // What arrived meanwhile
            this.paint();
        }
    }

    public change(key: string, changes: Partial<IDraft>) {
        this.proposed.update((drafts) =>
            drafts.map((draft) => {
                if (draft.key !== key) {
                    return draft;
                }

                const { album } = changes;
                const isOther =
                    album && (album.artist !== draft.album.artist || album.who?.[keyOf(album.artist)] !== draft.album.who?.[keyOf(album.artist)]);

                // Of another artist, it goes with other records
                return { ...draft, ...(isOther && this.placeOf(album)), ...changes };
            }),
        );
    }

    /** The same cleaning for every record. What each one knows of its own songs stays. Returns how to go back */
    public cleanAll({ rules, replacements }: ICleaning) {
        const artists = this.catalog.artistNames();

        return this.changeSome(
            this.proposed().map(({ key }) => key),
            (album) => applyCleaning(album, { ...NO_CLEANING, ...album.cleaning, rules, replacements }, artists),
        );
    }

    /** The same in all of these. What each one had besides stays. Returns how to go back */
    public changeAll(keys: string[], { artist, sure, genres, tags }: IChanges) {
        return this.changeSome(keys, (album) => {
            const rename = sure ? chooseArtist : renameArtist;
            const named = artist ? { ...rename(album, album.artist, artist), artist } : album;
            const words = [...genres.map((word) => ['genres', word] as const), ...tags.map((word) => ['tags', word] as const)];

            return { ...named, songs: words.reduce((songs, [kind, word]) => setWord(songs, kind, word, true), named.songs) };
        });
    }

    /** An artist that was written in another way, in all the records that have it */
    public rename(from: string, to: string) {
        return this.changeSome(
            this.proposed().map(({ key }) => key),
            (album) => renameArtist(album, from, to),
        );
    }

    /** They were one record. The first one stays, with the songs of all of them */
    public join(keys: string[]) {
        const [first, ...rest] = keys.flatMap((key) => this.find(key) ?? []).filter(canChange);

        if (!rest.length) {
            return;
        }

        this.change(first.key, {
            album: joinAlbums([first, ...rest].map(({ album }) => album)),
            folders: [...new Set([first, ...rest].flatMap(({ folders }) => folders))],
        });
        rest.forEach((one) => this.leave(one.key, first.key));
    }

    public async setCover(key: string, file: File) {
        const path = `${this.find(key)?.album.title ?? ''}`;
        const one = { key: nameOf({ file, path }), file, path };
        const known = this.find(key)?.covers.find((cover) => cover.key === one.key);

        this.files.set(one.key, this.files.get(one.key) ?? one);

        const cover = known ?? {
            ...{ key: one.key, url: URL.createObjectURL(file), name: file.name, path, sure: true },
            ...(await measureImage(file)),
        };

        this.change(key, { cover, covers: known ? this.find(key)!.covers : [cover, ...(this.find(key)?.covers ?? [])] });
    }

    /** Another one of the images that were found */
    public chooseCover(key: string, cover?: ICoverChoice) {
        this.change(key, { cover });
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
        } else {
            this.leave(from, to);
        }
    }

    /** Its songs are already in the other one, and its images too: only the ones that it did not have */
    private leave(from: string, to: string) {
        const [source, target] = [this.find(from)!, this.find(to)!];
        const there = new Map(target.covers.map((cover) => [cover.key, cover]));
        const covers = [...target.covers, ...source.covers.filter(({ key }) => !there.has(key))];

        source.covers.filter(({ key }) => there.has(key)).forEach(({ url }) => URL.revokeObjectURL(url));
        this.change(to, {
            covers,
            cover: target.cover ?? (source.cover && covers.find(({ key }) => key === source.cover!.key)),
        });
        this.proposed.update((drafts) => drafts.filter(({ key }) => key !== from));
    }

    public async discard(key: string) {
        const songs = this.find(key)?.album.songs ?? [];

        this.forgetCovers(key);
        this.proposed.update((drafts) => drafts.filter((draft) => draft.key !== key));
        await inLanes(songs, (song) => this.drop(song.key));
    }

    /** Creates the record. Its songs do not need to have arrived: when they do, it is published */
    public async save(key: string, publish: boolean): Promise<boolean> {
        const draft = this.find(key);

        if (!draft || draft.saving) {
            return false;
        }

        const failure = findMistakes(draft.album).length
            ? 'mistakes'
            : publish && this.catalog.people().unsure(draft.album).length
              ? 'unsure'
              : undefined;

        if (failure) {
            this.change(key, { failure });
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
            this.forgetCovers(key);
            this.proposed.update((drafts) => drafts.filter((one) => one.key !== key));
            // What was written now is suggested to the next one
            void Promise.all([this.catalog.refresh(), this.catalog.loadVocabulary()]).catch(() => {});

            return true;
        } catch (error) {
            this.change(key, { saving: false, failure: (error as { code?: string }).code ?? 'UNKNOWN' });

            return false;
        }
    }

    /** One after another: the first one that fails does not stop the rest. `publish` are the ones that are not drafts */
    public async saveAll(publish: string[]) {
        for (const { key } of this.drafts()) {
            await this.save(key, publish.includes(key));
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

    /** Returns how to go back */
    private changeSome(keys: string[], change: (album: IAlbumDraft) => IAlbumDraft) {
        const before = this.proposed().filter((draft) => keys.includes(draft.key) && canChange(draft));

        before.forEach(({ key, album }) => this.change(key, { album: change(album) }));

        return () =>
            before
                .filter(({ key }) => this.proposed().some((draft) => draft.key === key && canChange(draft)))
                .forEach(({ key, album }) => this.change(key, { album }));
    }

    private find(key: string) {
        return this.proposed().find((draft) => draft.key === key);
    }

    private async create({ album, into, join }: IDraft) {
        const files = album.songs.map(({ key }) => this.files.get(key)!);
        const ids = await inLanes(files, (one) => this.idOf(one));
        const { id } = await this.api.catalog.create(toCreate(album, ids, join ? into?.id : undefined, this.catalog.people()));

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

    private forgetCovers(key: string) {
        this.find(key)?.covers.forEach(({ url }) => URL.revokeObjectURL(url));
        this.change(key, { cover: undefined, covers: [] });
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
        const albums = toAlbums(
            songs.map(({ key, file, path, facts }) => ({ key, name: file.name, path, facts: facts! })),
            names,
        );
        const covers = await this.findCovers(albums, images);
        const drafts = albums.map((proposed): IDraft => {
            const { folders, ...album } = proposed;
            const found = covers.get(proposed)!;

            return {
                key: `draft-${this.count++}`,
                ...{ album, folders },
                ...{ cover: found[0]?.sure ? found[0] : undefined, covers: found },
                ...this.placeOf(album),
                saving: false,
            };
        });

        this.proposed.update((before) => [...before, ...drafts]);
        void this.askWho(drafts.map(({ key }) => key));
    }

    /** The record of the catalogue where its songs can go. While it is not clear whose it is, none */
    private placeOf(album: IAlbumDraft): Pick<IDraft, 'into' | 'join'> {
        const { person, state } = this.catalog.people().who(album.artist, album);
        const into = this.catalog
            .albums()
            .find(
                ({ title, artist, state: place }) =>
                    place !== 'trashed' &&
                    keyOf(title) === keyOf(album.title) &&
                    (person ? state !== 'unsure' && artist.id === person.id : keyOf(labelOf(artist)) === keyOf(album.artist)),
            );

        return { into: into && { id: into.id, title: into.title }, join: !!into };
    }

    /**
     * Whether, by its songs, a record is of another one with the name of its artist. It is only a hint: nobody waits for
     * it, and what somebody has said meanwhile stays
     */
    private async askWho(keys: string[]) {
        if (!this.catalog.vocabulary().suggestions) {
            return;
        }

        const asked = keys.flatMap((key) => {
            const { album } = this.find(key)!;
            const { person } = this.catalog.people().who(album.artist, album);
            const songs = album.songs
                .filter(({ title, artists }) => title.trim() && artists.every((name) => keyOf(name) === keyOf(album.artist)))
                .map(({ title }) => title)
                .slice(0, ASKED_SONGS);

            return person?.id && songs.length && keyOf(person.name) !== keyOf(VARIOUS_ARTISTS)
                ? [{ key, name: album.artist, record: { artistId: person.id, songs } }]
                : [];
        });

        for (let start = 0; start < asked.length; start += ASKED) {
            const some = asked.slice(start, start + ASKED);
            const { others } = await this.api.catalog
                .homonyms(some.map(({ record }) => record))
                .catch(() => ({ others: [] }) as Homonyms);

            for (const { record, artistId } of others) {
                this.doubt(some[record].key, some[record].name, artistId);
            }
        }
    }

    /** `artistId` is who it seems to be, when it is also here */
    private doubt(key: string, name: string, artistId?: string) {
        const album = this.find(key)?.album;

        if (!album || album.artist !== name || album.who?.[keyOf(name)] !== undefined) {
            return;
        }

        const other = this.catalog.people().all.find(({ id }) => id && id === artistId);

        this.change(key, {
            album: other
                ? chooseArtist(album, name, labelOf(other), false)
                : { ...album, strangers: [...(album.strangers ?? []), name] },
        });
    }

    /**
     * The images of the folders of each record, and the one that is inside of its first song, with the best one first. All
     * of them at once: the same image in two records is of neither of them
     */
    private async findCovers(albums: IProposedAlbum[], images: IStoredFile[]) {
        const sizes = new Map<string, ReturnType<typeof measureImage>>();
        const measure = ({ key, file }: IStoredFile) => {
            sizes.set(key, sizes.get(key) ?? measureImage(file));

            return sizes.get(key)!;
        };
        const found = await inLanes(albums, async ({ folders, songs, title }) => {
            const others = albums.map((album) => album.folders).filter((one) => one !== folders);
            const inside = await this.readInside(songs[0].key, title);
            const all = [...imagesOf(images, folders, others), ...(inside ? [inside] : [])];

            return {
                folders,
                images: await inLanes(all, async (one) => ({
                    ...{ key: one.key, name: one.file.name, path: one.path, inside: one === inside },
                    ...(await measure(one)),
                })),
            };
        });
        const repeated = repeatedPrints([
            ...found,
            ...this.proposed().map((draft) => ({ folders: draft.folders, images: draft.covers })),
        ]);

        return new Map(
            found.map(({ images: own }, index) => [
                albums[index],
                sortCovers(own, repeated)
                    // What the browser can not open is not of any use
                    .filter(({ width }) => width)
                    .map((one): ICoverChoice => ({ ...one, url: URL.createObjectURL(this.files.get(one.key)!.file) })),
            ]),
        );
    }

    private async readInside(song: string, title: string) {
        const { file: from, path } = this.files.get(song)!;
        const inside = await readCover(from).catch(() => undefined);

        if (!inside) {
            return undefined;
        }

        // With the date of the song: choosing it again finds the same file
        const file = new File([inside], `${title || from.name}.${inside.type.split('/')[1] ?? 'jpg'}`, {
            type: inside.type,
            lastModified: from.lastModified,
        });
        const one: IStoredFile = { key: nameOf({ file, path }), file, path };

        this.files.set(one.key, one);

        return one;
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
            () => this.catalog.refreshSoon(),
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
        // A song can arrive before its record is proposed: until then, nobody knows whose it is
        if (this.looking()) {
            return;
        }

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
