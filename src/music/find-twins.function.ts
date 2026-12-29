import { IAlbumDraft } from './album-draft.interface';
import { CatalogName } from './catalog-name.interface';
import { isNear } from './is-near.function';
import { keyOf } from './key-of.function';

export interface ITwin {
    /** How it is written here */
    name: string;
    /** Who it probably is */
    like: string;
}

const artistsOf = ({ artist, songs }: IAlbumDraft) => [artist, ...songs.flatMap(({ artists }) => artists)].filter(Boolean);

/** How many songs of all the records each artist has, with the ones that have the most first */
function countNames(albums: IAlbumDraft[]) {
    const names = new Map<string, { name: string; count: number }>();

    for (const name of albums.flatMap(artistsOf)) {
        const one = names.get(keyOf(name));

        names.set(keyOf(name), { name: one?.name ?? name, count: (one?.count ?? 0) + 1 });
    }

    return [...names.values()].sort((one, other) => other.count - one.count);
}

/** The artists that nobody knows yet, in all of these records. They are going to be created */
export function findNewArtists(albums: IAlbumDraft[], catalog: CatalogName[]): string[] {
    const known = new Set(catalog.map((one) => keyOf(typeof one === 'string' ? one : one.name)));

    return countNames(albums).flatMap(({ name }) => (known.has(keyOf(name)) ? [] : name));
}

/**
 * New artists that are nearly called as another one, of the catalogue or of what is being uploaded. Of two new ones, the
 * one with fewer songs is the wrong one
 */
export function findTwins(albums: IAlbumDraft[], catalog: CatalogName[]): ITwin[] {
    const known = catalog.map((one) => (typeof one === 'string' ? { name: one, artist: one } : one));
    const fresh = findNewArtists(albums, catalog);

    return fresh.flatMap((name, index) => {
        const like = known.find((one) => isNear(one.name, name))?.artist ?? fresh.slice(0, index).find((one) => isNear(one, name));

        return like ? { name, like } : [];
    });
}

export const twinsOf = (album: IAlbumDraft, twins: ITwin[]) => {
    const names = new Set(artistsOf(album).map(keyOf));

    return twins.filter(({ name }) => names.has(keyOf(name)));
};
