import { CatalogAlbum } from '@package';

import { keyOf } from '../../../../music/key-of.function';
import { labelOf } from '../../../../music/label-of.function';

export const ORDERS = ['updated', 'artist', 'title', 'released'] as const;
/** As if it was one more warning */
export const WITH_NOTE = 'note';
/** Somebody has to say who its artists are */
export const UNSURE = 'unsure';

export interface IFilter {
    text: string;
    artist: string;
    /** The code of one of them */
    warning: string;
    order: (typeof ORDERS)[number];
}

const compare = (one: string, other: string) => one.localeCompare(other, undefined, { numeric: true });

const SORT: Record<IFilter['order'], (one: CatalogAlbum, other: CatalogAlbum) => number> = {
    updated: (one, other) => compare(other.updatedAt, one.updatedAt),
    artist: (one, other) => compare(labelOf(one.artist), labelOf(other.artist)) || compare(one.released ?? '9', other.released ?? '9'),
    title: (one, other) => compare(one.title, other.title),
    // The newest one first, and the ones that do not say it at the end
    released: (one, other) => compare(other.released ?? '', one.released ?? ''),
};

function hasWarning({ note, unsure, warnings }: CatalogAlbum, warning: string) {
    switch (warning) {
        case WITH_NOTE:
            return !!note;
        case UNSURE:
            return !!unsure.length;
        default:
            return warnings.some(({ code }) => code === warning);
    }
}

/** The records with all these words, in their title, their artist, their year or their note */
export function searchCatalog(albums: CatalogAlbum[], { text, artist, warning, order }: IFilter): CatalogAlbum[] {
    const words = text.split(/\s+/).map(keyOf).filter(Boolean);

    return albums
        .filter((album) => {
            const written = keyOf([album.title, labelOf(album.artist), album.released ?? '', album.note ?? ''].join(' '));

            return (
                words.every((word) => written.includes(word)) &&
                (!artist || labelOf(album.artist) === artist) &&
                (!warning || hasWarning(album, warning))
            );
        })
        .sort(SORT[order]);
}
