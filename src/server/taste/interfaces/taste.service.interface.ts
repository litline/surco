import { Explore, Habit, Songs } from '../../../package';

import { IMap } from './map.interface';

export type Suggested = Exclude<Habit, 'forgotten' | 'repeat'>;

export interface ISuggestedList {
    id: Suggested;
    songs: string[];
    coverId?: string;
    /** The artists that it comes from. Nothing for the one that comes from all of them */
    artists: string[];
}

/** What Surco proposes to a person, the whole day */
export interface ISuggestions {
    lists: ISuggestedList[];
    /** Records that it does not know, the best ones first */
    albums: string[];
    /** Artists that are close to one that it likes */
    because: { artist: string; artists: string[] }[];
    /** What it listens to, the most first */
    artists: string[];
    genres: { word: string; part: number }[];
    decades: { word: number; part: number }[];
    /** Songs of the catalogue that it has listened to some time, and how many there are */
    heard: number;
    songs: number;
}

/** What each person may like, from what it listens to and from what is known of the music. Nobody else sees it */
export interface ITasteService {
    of(userId: string): Promise<ISuggestions>;
    /** Songs that go with this one, the closest first. The same for everybody */
    similar(id: string): Promise<string[]>;
    map(): Promise<IMap>;
}

export interface IExploreService {
    explore(userId: string): Promise<Explore>;
    similar(id: string): Promise<Songs>;
}
