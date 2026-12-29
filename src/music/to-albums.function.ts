import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import { applyCleaning } from './apply-cleaning.function';
import { CatalogName } from './catalog-name.interface';
import { ICleaning, SAFE_RULES } from './cleaning.interface';
import { readNames, splitDisc } from './file-names.function';
import { inOrder } from './in-order.function';
import { keyOf, looseKeyOf } from './key-of.function';
import { ISongFacts } from './song-facts.interface';
import { VARIOUS_ARTISTS } from './various-artists.const';

export interface IReadSong {
    key: string;
    name: string;
    path: string;
    facts: ISongFacts;
}

export interface IProposedAlbum extends IAlbumDraft {
    /** Where its songs were. Its cover may be there too */
    folders: string[];
}

interface ISong extends IReadSong {
    names: ReturnType<typeof readNames>;
    album?: string;
    disc?: number;
}

/** What programs write when nobody has chosen one */
const NO_GENRE =
    /^(other|otros?|general|general (?!midi)\S.*|unknown( genre)?|desconocido|genre|g[eé]nero|misc(ellaneous)?|none|n\/a|undefined|sin g[eé]nero)$/i;
const VARIOUS = /^(various( artists)?|varios( artistas| int[eé]rpretes)?|va|v\.a\.)$/i;
/** As the shops do it */
const SINGLE = 3;
const EP = 6;
const HALF_HOUR = 30 * 60;

/** The one that more of them say. With a tie, the first one */
function most<T>(values: (T | undefined)[]): T | undefined {
    const times = new Map<T, number>();

    values.forEach((value) => value !== undefined && times.set(value, (times.get(value) ?? 0) + 1));

    return [...times].sort(([, a], [, b]) => b - a)[0]?.[0];
}

export function typeOf(songs: Pick<ISongDraft, 'duration'>[], various: boolean) {
    const long = songs.reduce((sum, { duration = 0 }) => sum + duration, 0) > HALF_HOUR;

    if (various) {
        return 'compilation';
    }

    if (long || songs.length > EP) {
        return 'album';
    }

    return songs.length > SINGLE ? 'ep' : 'single';
}

/** Whose is it: what most of them say, or who is in all of them */
function artistOf(songs: ISong[]) {
    const said = most(songs.map(({ facts }) => facts.albumArtist));

    if (said) {
        return VARIOUS.test(said) ? VARIOUS_ARTISTS : said;
    }

    const first = new Map(songs.flatMap(({ facts: { artists } }) => (artists[0] ? [[keyOf(artists[0]), artists[0]]] : [])));

    if (first.size > 1 || songs.some(({ facts }) => facts.compilation)) {
        return VARIOUS_ARTISTS;
    }

    return [...first.values()][0] ?? most(songs.map(({ names }) => names.artist)) ?? '';
}

const saysWho = ({ facts }: ISong) => !!facts.albumArtist || facts.artists.length > 0;

/**
 * Whose is a group. When none of its songs say it, what is around them is only a guess, and it is of who is said by the
 * songs of the same record that were in the same folder
 */
function ownerOf(group: ISong[], groups: ISong[][]) {
    if (!group.some(saysWho)) {
        const folders = new Set(group.map(({ names }) => names.folder));
        const near = groups.filter(
            (other) =>
                other.some(saysWho) &&
                keyOf(other[0].album ?? '') === keyOf(group[0].album ?? '') &&
                other.some(({ names }) => folders.has(names.folder)),
        );
        const [owner, another] = new Set(near.map((other) => keyOf(artistOf(other))));

        if (owner && another === undefined) {
            return owner;
        }
    }

    return keyOf(artistOf(group));
}

/** `4 minutos.mp3` is a title, unless the songs around it also have a number */
function readOwnNames(songs: ISong[]) {
    const numbered = songs.filter(({ names }) => names.track !== undefined).length;

    return songs.map((song) =>
        song.names.whole && numbered - 1 < Math.max(1, (songs.length - 1) / 2)
            ? { ...song, names: { ...song.names, title: song.names.whole, track: undefined } }
            : song,
    );
}

/** The artists that its titles say. The rest are not of any use to clean it */
function namesIn(songs: ISongDraft[], names: Map<string, string>) {
    const text = songs.map(({ title }) => looseKeyOf(title)).join(' ');

    return [...names].filter(([key]) => key.length > 2 && text.includes(key)).map(([, name]) => name);
}

function toAlbum(group: ISong[], names: Map<string, string>, catalog: CatalogName[]): IProposedAlbum {
    const songs = readOwnNames(group);
    const artist = artistOf(songs);
    const various = artist === VARIOUS_ARTISTS;
    const drafts = songs.map(({ key, name, facts, names, disc }): ISongDraft => ({
        key,
        fileName: name,
        title: facts.title ?? names.title,
        artists: facts.artists.length ? facts.artists : [various ? (names.artist ?? '') : artist].filter(Boolean),
        disc: disc ?? 1,
        track: facts.track ?? names.track,
        year: facts.year ?? (names.released ? Number(names.released) : undefined),
        genres: facts.genres
            .filter((genre) => !NO_GENRE.test(genre))
            .map((genre) => genre.slice(0, 50))
            .slice(0, 20),
        moods: [],
        tags: [],
        duration: facts.duration,
        quality: facts.quality,
    }));

    const cleaning: ICleaning = { rules: SAFE_RULES, replacements: [], names: namesIn(drafts, names) };
    const title =
        // A folder is not always written as the record is
        most(songs.map(({ album, facts }) => (facts.album ? album : undefined))) ??
        most(songs.map(({ album }) => album)) ??
        '';
    const inFolder = most(songs.map(({ names }) => names.released));
    const inSongs = most(songs.map(({ facts }) => facts.released))?.slice(0, 4);
    // Another edition of a record says when it came out, and its songs when they did
    const agree = !inFolder || !inSongs || inFolder === inSongs || inFolder === most(drafts.map(({ year }) => year))?.toString();
    const album: IAlbumDraft = {
        title,
        artist,
        type: typeOf(drafts, various),
        released: most(songs.map(({ facts, names }) => facts.released ?? names.released)) ?? '',
        license: most(songs.map(({ facts }) => facts.license)) ?? '',
        credits: '',
        songs: drafts.sort(inOrder),
        ...(!agree && { years: { folder: inFolder!, songs: inSongs! } }),
    };
    const clean = applyCleaning(album, cleaning, catalog);
    // Their titles may have said who they are
    const [who, another] = new Set(clean.songs.flatMap(({ artists }) => artists.slice(0, 1)));

    return {
        ...clean,
        // A song alone is a record with its name
        title: title || (drafts.length === 1 ? clean.songs[0].title : ''),
        artist: clean.artist || (another ? VARIOUS_ARTISTS : (who ?? '')),
        folders: [...new Set(songs.flatMap(({ path, names: { folder } }) => [folder, path]))],
    };
}

/**
 * Puts the songs in records, with what they say and, when they do not, with where they were. `catalog` are the artists
 * that there are
 */
export function toAlbums(read: IReadSong[], catalog: CatalogName[] = []): IProposedAlbum[] {
    const songs = read.map((song): ISong => {
        const names = readNames(song.name, song.path);
        const { album, disc } = splitDisc(song.facts.album ?? names.album ?? '');

        return { ...song, names, album: album || undefined, disc: song.facts.disc ?? disc ?? names.disc };
    });
    const groups = new Map<string, ISong[]>();

    for (const song of songs) {
        const { albumArtist } = song.facts;
        // Two records can have the same title. Without knowing whose they are, the folder tells them apart
        const place = albumArtist ? keyOf(albumArtist) : `in ${song.names.folder}`;
        const key = JSON.stringify(song.album ? [keyOf(song.album), place] : [song.names.folder ? place : song.key]);

        groups.set(key, [...(groups.get(key) ?? []), song]);
    }

    // Some songs of a record may not say whose it is
    const whole = new Map<string, ISong[]>();
    const all = [...groups.values()];

    for (const [key, group] of groups) {
        const [{ album }] = group;
        const name = album ? JSON.stringify([keyOf(album), ownerOf(group, all)]) : key;

        whole.set(name, [...(whole.get(name) ?? []), ...group]);
    }

    const written = songs.flatMap(({ facts }) => [facts.albumArtist ?? '', ...facts.artists]);
    const times = new Map<string, number>();

    written.forEach((name) => times.set(name, (times.get(name) ?? 0) + 1));

    // Of the ways to write a name, the one that is seen the most: the last one stays
    const artists = new Map(
        [...times].sort(([, a], [, b]) => a - b).map(([name]): [string, string] => [looseKeyOf(name), name]),
    );

    return [...whole.values()].map((group) => toAlbum(group, artists, catalog));
}
