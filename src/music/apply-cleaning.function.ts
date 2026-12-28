import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import { CatalogName } from './catalog-name.interface';
import { cleanSongs, toNames, withoutAlias } from './clean-songs.function';
import { CLEAN_RULES, CleanRule, IAlias, ICleaning, ISongText } from './cleaning.interface';
import { inOrder } from './in-order.function';
import { looseKeyOf } from './key-of.function';

export const NO_CLEANING: ICleaning = { rules: [], replacements: [], names: [] };

const FIELDS = ['title', 'artists', 'disc', 'track', 'year'] as const;

const textOf = ({ title, artists, disc, track, year }: ISongDraft): ISongText => ({ title, artists, disc, track, year });
const isSame = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other);

const clean = (album: IAlbumDraft, cleaning: ICleaning, catalog: CatalogName[]) =>
    cleanSongs(
        { ...album, songs: album.songs.map((song) => ({ ...(song.raw ?? textOf(song)), fileName: song.fileName })) },
        cleaning,
        catalog,
    );

/** How somebody is called with these rules: `Kami aka Kiki Sound` is Kami, and Kami can be Kamikaze in the catalogue */
function toCalled(artist: string, { rules }: ICleaning, names: Map<string, string>) {
    const alone = rules.includes('aliases') ? withoutAlias(artist) : artist;
    const known = names.get(looseKeyOf(alone));

    return known && (rules.includes('names') || alone !== artist) ? known : alone;
}

/** Whose is the record, cleaned as its songs. When that is turned off, as it was */
function nameArtist({ artist, cleaning: before }: IAlbumDraft, cleaning: ICleaning, catalog: CatalogName[]) {
    const names = toNames(catalog);
    // Unless somebody has written another one since then
    const isLeft = before?.artist !== undefined && toCalled(before.artist, before, names) === artist;
    const was = isLeft ? before.artist! : artist;
    const called = toCalled(was, cleaning, names);

    return { artist: called, cleaning: { ...cleaning, artist: called === was ? undefined : was } };
}

/**
 * Cleans a record from what its songs said at the beginning, so everything can be undone. What somebody has written by
 * hand is not touched: it is what is not as the last cleaning left it
 */
export function applyCleaning(album: IAlbumDraft, cleaning: ICleaning, catalog: CatalogName[]): IAlbumDraft {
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
export function countRules(album: IAlbumDraft, catalog: CatalogName[]): Map<CleanRule, number> {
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

const isAlias = (one: IAlias, other: IAlias) => one.artist === other.artist && one.other === other.other;

/** Who is who, as its songs say. Not of who does not play in it anymore */
export function findAliases({ songs }: IAlbumDraft): IAlias[] {
    const all = songs.flatMap(({ auto, artists }) => (auto?.aliases ?? []).filter(({ artist }) => artists.includes(artist)));

    return all.filter((one, index) => all.findIndex((other) => isAlias(one, other)) === index);
}

/** The ones that somebody has confirmed */
export const confirmedAliases = (album: IAlbumDraft) =>
    findAliases(album).filter((one) => album.aliases?.some((other) => isAlias(one, other)));

/** Confirms one, or not anymore */
export const toggleAlias = (album: IAlbumDraft, alias: IAlias) => {
    const confirmed = confirmedAliases(album);
    const left = confirmed.filter((one) => !isAlias(one, alias));

    return left.length < confirmed.length ? left : [...confirmed, alias];
};
