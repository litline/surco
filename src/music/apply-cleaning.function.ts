import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import { cleanSongs } from './clean-songs.function';
import { CLEAN_RULES, CleanRule, ICleaning, ISongText } from './cleaning.interface';
import { inOrder } from './in-order.function';
import { looseKeyOf } from './key-of.function';

export const NO_CLEANING: ICleaning = { rules: [], replacements: [], names: [] };

const FIELDS = ['title', 'artists', 'disc', 'track', 'year'] as const;

const textOf = ({ title, artists, disc, track, year }: ISongDraft): ISongText => ({ title, artists, disc, track, year });
const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

const clean = (album: IAlbumDraft, cleaning: ICleaning, catalog: string[]) =>
    cleanSongs(
        { ...album, songs: album.songs.map((song) => ({ ...(song.raw ?? textOf(song)), fileName: song.fileName })) },
        cleaning,
        catalog,
    );

/** Whose is the record, as it is in the catalogue. When that is turned off, as it was */
function nameArtist({ artist, cleaning: before }: IAlbumDraft, cleaning: ICleaning, catalog: string[]) {
    const key = looseKeyOf(artist);
    const was = before?.artist !== undefined && looseKeyOf(before.artist) === key ? before.artist : artist;
    const own = cleaning.rules.includes('names') && key && catalog.find((name) => looseKeyOf(name) === key);

    return { artist: own || was, cleaning: { ...cleaning, artist: own ? was : undefined } };
}

/**
 * Cleans a record from what its songs said at the beginning, so everything can be undone. What somebody has written by
 * hand is not touched: it is what is not as the last cleaning left it
 */
export function applyCleaning(album: IAlbumDraft, cleaning: ICleaning, catalog: string[]): IAlbumDraft {
    const cleaned = clean(album, cleaning, catalog);
    const gone = new Set(album.songs.map(({ auto }) => auto?.credit));
    const songs = album.songs.map((song, index): ISongDraft => {
        const raw = song.raw ?? textOf(song);
        const before = song.auto ?? raw;
        const auto = cleaned[index].text;
        const changes = FIELDS.filter((field) => isSame(song[field], before[field])).map((field) => [field, auto[field]]);

        return { ...song, ...Object.fromEntries(changes), raw, auto };
    });

    return {
        ...album,
        ...nameArtist(album, cleaning, catalog),
        credits: [
            ...(album.credits ? album.credits.split('\n').filter((line) => !gone.has(line)) : []),
            ...songs.flatMap(({ auto }) => auto?.credit ?? []),
        ].join('\n'),
        songs: songs.sort(inOrder),
    };
}

/** In how many songs each rule finds something, also the ones that are off */
export function countRules(album: IAlbumDraft, catalog: string[]): Map<CleanRule, number> {
    const cleaned = clean(album, { ...(album.cleaning ?? NO_CLEANING), rules: CLEAN_RULES }, catalog);

    return new Map(CLEAN_RULES.map((rule) => [rule, cleaned.filter(({ hits }) => hits.has(rule)).length]));
}

/** How many songs are not as they were read, without what is written by hand */
export const countCleaned = ({ songs }: IAlbumDraft) =>
    songs.filter(({ raw, auto }) => raw && auto && (raw.title !== auto.title || !isSame(raw.artists, auto.artists))).length;

/** What was there before cleaning, when it is not what there is now */
export const wasBefore = ({ raw, title, artists }: ISongDraft) => ({
    title: raw && raw.title !== title ? raw.title : undefined,
    artists: raw && !isSame(raw.artists, artists) ? raw.artists.join('; ') : undefined,
});
