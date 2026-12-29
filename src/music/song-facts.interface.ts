/** How a file sounds */
export interface IQuality {
    /** `MP3`, `FLAC` */
    format?: string;
    /** Nothing is lost in it, although it needs few bytes */
    lossless: boolean;
    kbps?: number;
    khz?: number;
}

/** What a file says about itself. A lot of them say little, or nothing */
export interface ISongFacts {
    title?: string;
    artists: string[];
    /** Whose is the record, when it is not only of who plays */
    albumArtist?: string;
    album?: string;
    /** `1975`, `1975-04` or `1975-04-14`: when this record came out */
    released?: string;
    /** When the song did. In a compilation it is not the same */
    year?: number;
    genres: string[];
    disc?: number;
    track?: number;
    /** Seconds */
    duration?: number;
    license?: string;
    /** Songs of many, put together */
    compilation: boolean;
    quality?: IQuality;
}

export const NO_FACTS: ISongFacts = { artists: [], genres: [], compilation: false };
