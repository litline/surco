import { AlbumType } from '../package';

import { IAlias, ICleanedText, ICleaning, ISongText } from './cleaning.interface';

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
    /** What it said before cleaning it, and what the last cleaning left */
    raw?: ISongText;
    auto?: ICleanedText;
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
    /** How its songs are cleaned. It is not saved: only what comes out of it */
    cleaning?: ICleaning;
    /** Of what its songs say about who is who, what somebody has confirmed */
    aliases?: IAlias[];
}
