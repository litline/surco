/** What can be cleaned. Each one can be turned on and off, and the rest stay as they were */
export type CleanRule =
    | 'files'
    | 'unnamed'
    | 'ads'
    | 'underscores'
    | 'number'
    | 'artist'
    | 'cut'
    | 'longer'
    | 'aliases'
    | 'guests'
    | 'split'
    | 'credits'
    | 'capitals'
    | 'names';

/** `Kami aka Kiki Sound` */
export interface IAlias {
    artist: string;
    other: string;
}

/** What is written of a song and can be cleaned */
export interface ISongText {
    title: string;
    artists: string[];
    disc: number;
    track?: number;
    year?: number;
}

export interface ICleanedText extends ISongText {
    /** Who made it, for the credits of the record */
    credit?: string;
    /** Who else its artists are, as it says */
    aliases?: IAlias[];
}

export interface IReplacement {
    find: string;
    by: string;
    regex: boolean;
}

/** `%artista% - %título%`, and where it is read */
export interface IPattern {
    text: string;
    from: 'title' | 'file';
}

export interface ICleaning {
    rules: CleanRule[];
    /** One after another, after the rules */
    replacements: IReplacement[];
    /** Before the rules */
    pattern?: IPattern;
    /** Artists that were known when it was read, besides the ones of the catalogue */
    names: string[];
    /** Whose was the record, before writing it as in the catalogue */
    artist?: string;
}

/** What is right nearly always. The rest is chosen by who looks at it */
export const SAFE_RULES: CleanRule[] = ['unnamed', 'ads', 'underscores', 'number', 'artist', 'cut', 'aliases'];
/** They write what the file says instead of what the song says */
export const FILE_RULES: CleanRule[] = ['longer', 'files'];
/** In the order in which they are shown */
export const CLEAN_RULES: CleanRule[] = [
    ...SAFE_RULES,
    ...FILE_RULES,
    ...(['guests', 'split', 'credits', 'capitals', 'names'] as const),
];
