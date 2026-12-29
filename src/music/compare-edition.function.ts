import { IAlbumDraft } from './album-draft.interface';
import { IMatchable, matchSongs } from './match-songs.function';

export interface IEdition {
    title: string;
    released?: string;
    songs: IMatchable[];
}

export interface IDifference {
    /** What changes: of the record, or of the song `key` */
    field: 'name' | 'released' | 'title' | 'track';
    key?: string;
    from: string;
    to: string;
}

export interface IComparison {
    differences: IDifference[];
    /** Songs that are there, and not here */
    missing: IMatchable[];
    /** The other way: their keys and their names */
    extra: { key: string; title: string }[];
}

/** The same written with other signs is not a difference: `Don’t` and `Don't` */
const plain = (text: string) =>
    text
        .normalize('NFC')
        .replace(/[’‘´`]/g, "'")
        .replace(/[“”«»]/g, '"')
        .replace(/[‐‑–—]/g, '-')
        .replace(/…/g, '...')
        .replace(/\s+/g, ' ')
        .trim();
const placeOf = ({ disc, track }: Pick<IMatchable, 'disc' | 'track'>) => `${disc}-${track ?? '?'}`;

/** What a record says in another way than somebody who knows about it. Nothing is changed */
export function compareEdition(album: IAlbumDraft, edition: IEdition): IComparison {
    const places = matchSongs(album.songs, edition.songs);
    const differences: IDifference[] = [];
    const add = (difference: IDifference) =>
        plain(difference.from) !== plain(difference.to) && differences.push(difference);

    add({ field: 'name', from: album.title, to: edition.title });

    // Less exact than what is written is not better
    if (edition.released && !album.released.startsWith(edition.released)) {
        add({ field: 'released', from: album.released, to: edition.released });
    }

    album.songs.forEach((song, index) => {
        const place = places[index];

        if (place !== undefined) {
            const other = edition.songs[place];

            add({ field: 'title', key: song.key, from: song.title, to: other.title });
            add({ field: 'track', key: song.key, from: placeOf(song), to: placeOf(other) });
        }
    });

    return {
        differences,
        missing: edition.songs.filter((_, place) => !places.includes(place)),
        extra: album.songs.flatMap(({ key, title }, index) => (places[index] === undefined ? { key, title } : [])),
    };
}

/** Only what was accepted */
export function acceptDifferences(album: IAlbumDraft, accepted: IDifference[]): IAlbumDraft {
    return accepted.reduce((now, { field, key, to }) => {
        if (field === 'name') {
            return { ...now, title: to };
        }

        if (field === 'released') {
            // Somebody has decided it: there is nothing left to doubt
            return { ...now, released: to, years: undefined };
        }

        const [disc, track] = to.split('-').map(Number);

        return {
            ...now,
            songs: now.songs.map((song) =>
                song.key !== key
                    ? song
                    : field === 'title'
                      ? { ...song, title: to }
                      : { ...song, disc, track: track || undefined },
            ),
        };
    }, album);
}
