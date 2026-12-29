import { IConnection, PartQueue, UploadTransfer } from '@litline/vitral/transfer';

import type { KnownFile, SurcoApiClient, Upload } from '../package';

import { findPieces, joinAlbums } from '../music/find-pieces.function';
import { findTwins, twinsOf } from '../music/find-twins.function';
import { findWarnings } from '../music/find-warnings.function';
import { People } from '../music/people.class';
import { isAudio, isWanted } from '../music/is-music.function';
import { IMusicFile } from '../music/music-file.interface';
import { openZips } from '../music/open-zips.function';
import { readFacts } from '../music/read-facts.function';
import { ISongFacts, NO_FACTS } from '../music/song-facts.interface';
import { IProposedAlbum, toAlbums } from '../music/to-albums.function';
import { toMetadata } from '../music/to-metadata.function';
import { toCreate } from '../ssr/app/catalog/functions/album-form.function';
import { inLanes } from '../ssr/app/common/functions/in-lanes.function';

import { readFolder } from './read-folder.function';
import { Say } from './say.function';

export interface IUploadOptions {
    folder: string;
    /** Only says what would be done */
    dry?: boolean;
    /** The pieces of a record are one */
    join?: boolean;
    api: Pick<SurcoApiClient, 'catalog' | 'connections' | 'uploads'>;
    connect: () => Promise<IConnection>;
    /** What is known of all of it, besides what its songs say */
    about?: { license?: string; note?: string };
    /** Each draft, once it is written and before its songs arrive */
    made?: (id: string) => Promise<void>;
    say: Say;
    log: (text: string) => void;
}

interface ISong extends IMusicFile {
    key: string;
    facts: ISongFacts;
    upload?: Upload;
    id?: string;
    arrived?: boolean;
}

/** The most that the API takes each time */
const KNOWN = 100;
/** Songs that move at once */
const FILES = 4;
/** What the catalogue finds again by itself is not written in the note */
const FOUND_AGAIN = ['unsure', 'gap', 'noTrack', 'repeatedSong', 'repeatedTrack', 'years'];
const NOTE = 2000;

/** The same as the screen does, with everything as a draft: somebody has to look at it. Returns how many failed */
export async function upload({ folder, dry, join, api, connect, about = {}, made, say, log }: IUploadOptions): Promise<number> {
    const { files, broken } = await openZips(
        await readFolder(folder, (name) => isWanted(name) || /\.zip$/i.test(name)),
        isWanted,
        (name) => log(say('uploads.opening', { name })),
    );
    const music = files.filter(({ file }) => isAudio(file));

    if (broken.length) {
        log(say('uploads.broken', { names: broken.join(', ') }));
    }

    const known = await findKnown(api, music);
    const written = music.filter((_, index) => known.get(index)?.album);
    // One that was halfway goes on, although its record is already written
    const left = music.flatMap((one, index) =>
        known.get(index)?.album && known.get(index)!.state === 'arriving' ? [toSong(one, index, known)] : [],
    );
    const songs = music.flatMap((one, index) => (known.get(index)?.album ? [] : [toSong(one, index, known)]));

    if (written.length) {
        log(say('uploads.known', { count: written.length }));
    }

    await inLanes(songs, async (song) => {
        song.facts = await readFacts(song.file).catch(() => NO_FACTS);
    });

    const people = new People((await api.catalog.vocabulary()).people);
    const { names } = people;
    const albums = toRecords(
        toAlbums(
            songs.map(({ key, file, path, facts }) => ({ key, name: file.name, path, facts })),
            names,
        ),
        join,
    );
    const twins = findTwins(albums, names);
    const pieces = findPieces(albums.map((album, index) => ({ key: `${index}`, album, folders: album.folders })));
    const byKey = new Map(songs.map((song) => [song.key, song]));
    const queue = new PartQueue({
        open: connect,
        onState: (state) => {
            // It goes on trying: whoever is there knows what it waits for
            if (['blocked', 'offline', 'unavailable'].includes(state)) {
                log(say(`uploads.queue.${state}`));
            }
        },
    });
    let failed = broken.length;

    try {
        for (const [index, album] of albums.entries()) {
            const own = [
                ...pieces
                    .filter((group) => group.some(({ key }) => key === `${index}`))
                    .map((group) => ({ code: 'pieces', what: group.map((one) => one.album.title).join(', ') })),
                ...people.doubts(album).map(({ name, state }) => ({ code: state, what: name })),
                ...twinsOf(album, twins).map(({ name, like }) => ({ code: 'twins', what: `${name} → ${like}` })),
                ...findWarnings(album),
            ];
            const lines = own.map(({ code, what }) => ({ code, text: say(`editor.warnings.${code}`, { what }) }));

            log(`\n${album.artist} — ${album.title}${album.released && ` (${album.released})`}: ${album.songs.length}`);
            lines.forEach(({ text }) => log(`  ! ${text}`));

            if (dry) {
                continue;
            }

            try {
                const own = album.songs.map(({ key }) => byKey.get(key)!);
                const ids = await inLanes(own, async (song) => (song.id ??= (await register(api, song)).id));
                const note = [
                    ...(about.note ? [about.note] : []),
                    ...lines.filter(({ code }) => !FOUND_AGAIN.includes(code)).map(({ text }) => text),
                ]
                    .join('\n')
                    .slice(0, NOTE);
                const license = about.license ?? album.license;

                const { id } = await api.catalog.create(toCreate({ ...album, license, note }, ids, undefined, people));

                await made?.(id);
                failed += await send(api, queue, own, log);
            } catch (error) {
                failed++;
                log(`  ✗ ${String((error as Error).message ?? error)}`);
            }
        }

        if (!dry) {
            failed += await send(api, queue, left, log);
        }
    } finally {
        queue.close();
    }

    log(`\n${say(dry ? 'keys.done.dry' : 'keys.done.made', { count: albums.length })}`);

    return failed;
}

const toSong = (one: IMusicFile, index: number, known: Map<number, KnownFile>): ISong => ({
    ...{ ...one, key: `${index}`, facts: NO_FACTS },
    ...{ id: known.get(index)?.id, arrived: known.get(index)?.state === 'arrived' },
});

function toRecords(albums: IProposedAlbum[], join = false): IProposedAlbum[] {
    if (!join) {
        return albums;
    }

    const groups = findPieces(albums.map((album, index) => ({ key: `${index}`, album, folders: album.folders })));
    const joined = new Map(
        groups.map(([first, ...rest]) => [
            first.album,
            {
                ...joinAlbums([first, ...rest].map(({ album }) => album)),
                folders: [...new Set([first, ...rest].flatMap(({ folders }) => folders))],
            },
        ]),
    );
    const gone = new Set(groups.flatMap(([, ...rest]) => rest.map(({ album }) => album)));

    return albums.filter((album) => !gone.has(album)).map((album) => joined.get(album) ?? album);
}

async function findKnown(api: IUploadOptions['api'], files: IMusicFile[]) {
    const known = new Map<number, KnownFile>();

    for (let start = 0; start < files.length; start += KNOWN) {
        const some = files.slice(start, start + KNOWN).map(({ file, path }) => ({
            ...{ name: file.name, path, size: file.size, modifiedAt: new Date(file.lastModified).toISOString() },
        }));

        (await api.uploads.known(some)).forEach((one) => known.set(start + one.index, one));
    }

    return known;
}

const register = async (api: IUploadOptions['api'], song: ISong) =>
    (song.upload = await api.uploads.create({
        ...{ name: song.file.name, path: song.path, size: song.file.size, type: song.file.type },
        ...{ modifiedAt: new Date(song.file.lastModified).toISOString(), metadata: toMetadata(song.facts) },
    }));

/** Until all of them have arrived, or can not. Returns how many could not */
async function send(api: IUploadOptions['api'], queue: PartQueue, songs: ISong[], log: (text: string) => void) {
    let failed = 0;

    await inLanes(
        songs.filter(({ arrived }) => !arrived),
        async (song) => {
            const ended = await new Promise<string>((resolve) => {
                const transfer: UploadTransfer = new UploadTransfer(
                    { file: song.file, path: song.path, removeLocation: true },
                    {
                        // Its permission is only good for a while: the next time it is another one
                        create: async () => {
                            const now = song.upload ?? (await register(api, song));

                            song.upload = undefined;

                            return now as never;
                        },
                        complete: (id) => api.uploads.complete(id) as Promise<never>,
                        cancel: async () => {},
                    },
                    queue,
                    () => ['done', 'failed'].includes(transfer.current) && resolve(transfer.current),
                );

                void transfer.start();
            });

            if (ended === 'failed') {
                failed++;
            }

            log(`  ${ended === 'failed' ? '✗' : '✓'} ${song.file.name}`);
        },
        FILES,
    );

    return failed;
}
