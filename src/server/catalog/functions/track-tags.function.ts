import { AlbumType } from '../../../package';

/** What Vitral takes for the name of a tag, and for the one of a folder */
const LONGEST_TAG = 64;
const LONGEST_FOLDER = 128;
/** Of the id, to tell apart two that start the same way */
const MARK = 6;

export interface INamed {
    id: string;
    name: string;
}

export interface ITaggedAlbum {
    artist: INamed;
    /** Its title, or what tells it apart from another one of the same artist */
    label: INamed;
    type: AlbumType;
    released?: string | null;
}

export interface ITaggedTrack {
    artists: INamed[];
    disc: number;
    track?: number | null;
    year?: number | null;
    genres: string[];
    moods: string[];
    tags: string[];
}

function fit(text: string, id: string, longest: number) {
    const letters = [...text];

    return letters.length <= longest
        ? text
        : `${letters.slice(0, longest - MARK - 1).join('').trimEnd()}~${id.slice(0, MARK)}`;
}

/** `artist:Triana`. A name that is too long is cut, with a piece of its id behind */
export const namedTag = (kind: 'album' | 'album-artist' | 'artist', { id, name }: INamed) =>
    fit(`${kind}:${name}`, id, LONGEST_TAG);

export const folderName = ({ id, name }: INamed) => fit(name, id, LONGEST_FOLDER);

/** The ones that make a record: of whom it is, and which one */
export const albumTags = ({ artist, label }: ITaggedAlbum) => [
    namedTag('album-artist', artist),
    namedTag('album', label),
];

/** Everything that is known about a song, except whether it is published */
export function trackTags(album: ITaggedAlbum, { artists, disc, track, year, genres, moods, tags }: ITaggedTrack) {
    const names = [
        'kind:audio',
        ...albumTags(album),
        `type:${album.type}`,
        ...(album.released ? [`released:${album.released}`] : []),
        ...artists.map((artist) => namedTag('artist', artist)),
        ...(year ? [`year:${year}`, `decade:${Math.floor(year / 10) * 10}`] : []),
        ...genres.map((genre) => `genre:${genre}`),
        `disc:${disc}`,
        ...(track ? [`track:${track}`] : []),
        ...moods.map((mood) => `mood:${mood}`),
        ...tags.map((tag) => `tag:${tag}`),
    ];

    // For Vitral, capitals do not make another tag
    return [...new Map(names.map((name) => [name.toLowerCase(), name])).values()];
}

/** The start of every tag that Surco writes, except the ones that never go away */
export const OWN_TAGS = /^(album-artist|album|artist|decade|disc|genre|mood|released|tag|track|type|year):/;
