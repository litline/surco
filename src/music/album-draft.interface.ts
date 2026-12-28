import { AlbumType } from '../package';

export interface ISongDraft {
    /** Of the file, for who made the draft */
    key: string;
    fileName: string;
    title: string;
    artists: string[];
    disc: number;
    track?: number;
    year?: number;
    genres: string[];
    moods: string[];
    tags: string[];
    duration?: number;
}

/** A record as it is written in the screens: the ones that are proposed, and the ones that there are */
export interface IAlbumDraft {
    title: string;
    artist: string;
    type: AlbumType;
    released: string;
    license: string;
    credits: string;
    songs: ISongDraft[];
}
