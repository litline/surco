import { AlbumType } from '../package';

import { IAlias, ICleanedText, ICleaning, ISongText } from './cleaning.interface';
import { IQuality } from './song-facts.interface';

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
    /** Only while its file is here */
    quality?: IQuality;
    /** What it said before cleaning it, and what the last cleaning left */
    raw?: ISongText;
    auto?: ICleanedText;
}

/** When it came out, by what is around it and by what its songs say. One of them is wrong */
export interface IYears {
    folder: string;
    songs: string;
}

/** A record as it is written in the screens: the ones that are proposed, and the ones that there are */
export interface IAlbumDraft {
    title: string;
    artist: string;
    type: AlbumType;
    released: string;
    license: string;
    credits: string;
    /** Only for who keeps the catalogue */
    note?: string;
    songs: ISongDraft[];
    /** Until somebody says which one is right */
    years?: IYears;
    /** How its songs are cleaned. It is not saved: only what comes out of it */
    cleaning?: ICleaning;
    /** Whether somebody has said who each name is, by its key. Only of the ones that several could be */
    who?: Record<string, boolean>;
    /** Names that, by what is said outside, are not of who has them here */
    strangers?: string[];
    /** Of what its songs say about who is who, what somebody has confirmed */
    aliases?: IAlias[];
}
