import { IAlbumDraft } from './album-draft.interface';
import { inOrder } from './in-order.function';
import { isNear } from './is-near.function';
import { keyOf } from './key-of.function';
import { splitArtists } from './split-artists.function';
import { typeOf } from './to-albums.function';
import { VARIOUS_ARTISTS } from './various-artists.const';

export interface IPiece {
    key: string;
    album: IAlbumDraft;
    /** Where its songs were */
    folders: string[];
}

const TOGETHER = /\s+(?:&|y|e|and|x|con)\s+|\s*[,/;]\s*/i;

/** `Extremoduro y meth.` is also of `Extremoduro` */
function isSameArtist(one: string, other: string) {
    const names = (artist: string) => [artist, ...splitArtists([artist]), ...artist.split(TOGETHER)];

    return names(one).some((name) => names(other).some((another) => isNear(name, another)));
}

const places = ({ songs }: IAlbumDraft) => songs.map(({ disc, track }) => `${disc}-${track}`);

/** They complete each other: no number is in both, and every song has one */
function fits(one: IAlbumDraft, other: IAlbumDraft) {
    const taken = new Set(places(one));

    return [...one.songs, ...other.songs].every(({ track }) => track) && places(other).every((place) => !taken.has(place));
}

/** Records that seem to be one: they were in the same folder, are of the same artist and do not repeat any number */
export function findPieces<T extends IPiece>(albums: T[]): T[][] {
    const groups: T[][] = [];

    // The one that has the most songs is the record, and the rest are its pieces
    for (const album of [...albums].sort((one, other) => other.album.songs.length - one.album.songs.length)) {
        const group = groups.find(
            (pieces) =>
                pieces.some(({ folders }) => folders.some((folder) => folder && album.folders.includes(folder))) &&
                isSameArtist(pieces[0].album.artist, album.album.artist) &&
                pieces.every((piece) => fits(piece.album, album.album)),
        );

        if (group) {
            group.push(album);
        } else {
            groups.push([album]);
        }
    }

    return groups.filter(({ length }) => length > 1);
}

/** Only one, called as the first one. What the first one does not know is taken from the rest */
export function joinAlbums([first, ...rest]: IAlbumDraft[]): IAlbumDraft {
    const all = [first, ...rest];
    const songs = all.flatMap((album) => album.songs).sort(inOrder);
    const known = (field: 'license' | 'note' | 'released') => all.map((album) => album[field]).find((text) => text?.trim()) ?? '';

    return {
        ...first,
        type: typeOf(songs, keyOf(first.artist) === keyOf(VARIOUS_ARTISTS)),
        released: known('released'),
        license: known('license'),
        note: known('note'),
        credits: all.flatMap(({ credits }) => credits || []).join('\n'),
        years: all.find(({ years }) => years)?.years,
        songs,
    };
}
