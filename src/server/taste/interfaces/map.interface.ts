/** What is known of a song that can be recommended */
export interface ISongFacts {
    id: string;
    album: string;
    artists: string[];
    genres: string[];
    moods: string[];
    tags: string[];
    decade: number | null;
    coverId: string | null;
    /** How many have listened to it lately */
    people: number;
}

/** Why two artists have something to do with each other */
export type Tie = 'group' | 'outside' | 'people' | 'person';

export interface ITie {
    one: string;
    other: string;
    kind: Tie;
    /** From 0 to 1, how much of it there is. It is always all for a person, or a group */
    amount: number;
}

export interface IMapSong extends ISongFacts {
    /**
     * What is written on it, by how much each word says. Its length is 1, or 0 without words. All the songs that say the
     * same have the same one
     */
    words: Map<string, number>;
    /** From 0 to 1 */
    fame: number;
}

/** The catalogue as recommendations see it. The same for everybody */
export interface IMap {
    songs: Map<string, IMapSong>;
    /** Songs of each artist */
    byArtist: Map<string, IMapSong[]>;
    /** Of each artist, the ones that are close to it, from 0 to 1. The closest ones first */
    near: Map<string, Map<string, number>>;
    /** How the genres are written in the catalogue */
    spelling: Map<string, string>;
}

/** What somebody likes, or what a song is like */
export interface ITaste {
    /** From 0 to 1 */
    artists: Map<string, number>;
    /** As in `IMapSong` */
    words: Map<string, number>;
}

/** What somebody has done with a song */
export interface IHeard {
    id: string;
    /** Times it was listened to. The old ones count less */
    times: number;
    favorite: boolean;
    listed: boolean;
}
