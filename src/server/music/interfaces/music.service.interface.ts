import {
    Album,
    AlbumDetail,
    ArtistDetail,
    ArtistSummary,
    Filters,
    Habit,
    HabitSummary,
    Home,
    Play,
    SearchResults,
    Song,
    SongFilter,
    SongOrder,
    SongPage,
    Songs,
    TrackDownload,
    ViewDetail,
} from '../../../package';

/** What listeners see. Vitral says which songs are published: without it there is nothing to show, nor to play */
export interface IMusicService {
    /** With what this person has listened to */
    home(userId: string): Promise<Home>;
    /** The last ones first */
    albums(): Promise<Album[]>;
    album(id: string): Promise<AlbumDetail>;
    /** `hidden`: also the ones of records that are not published */
    cover(id: string, size: 'large' | 'small', hidden: boolean): Promise<Buffer>;
}

export interface IArtistService {
    /** The ones with something to listen to, by name. With words, only the ones that have them */
    all(words?: string[]): Promise<ArtistSummary[]>;
    one(id: string): Promise<ArtistDetail>;
}

/** Songs of any record */
export interface ISongService {
    /** With a page, only that part, and how many there are */
    songs(filter: SongFilter, order?: SongOrder, page?: SongPage): Promise<Songs>;
    view(id: string): Promise<ViewDetail>;
    /** The ones of these that are still published, in any order */
    available(ids: string[]): Promise<Song[]>;
    filters(): Promise<Filters>;
    /** The first ones to filter by that have what is written */
    artistsLike(text: string): Promise<Filters['artists']>;
    artistsOf(ids: string[]): Promise<Filters['artists']>;
    search(text: string): Promise<SearchResults>;
}

/** Lists of each person that come from what it listens to */
export interface IHabitService {
    /** The ones with enough songs */
    all(userId: string): Promise<HabitSummary[]>;
    /** Of them, only what Surco proposes */
    suggested(userId: string): Promise<HabitSummary[]>;
    one(userId: string, habit: Habit): Promise<Songs>;
}

export interface IListenService {
    /** Permission for this person to ask for the parts of a song. It fails when it is not published */
    download(userId: string, id: string): Promise<TrackDownload>;
    /** It has listened to it, or left it at the beginning */
    play(userId: string, id: string, play?: Play): Promise<void>;
}

/** What everybody sees the same */
export interface IMemoryService {
    /** Begins to know when something changes */
    start(): Promise<void>;
    /** What `ask` said the last time, if nothing has changed. Nobody can change what it returns: others have it too */
    of<T>(name: string, ask: () => Promise<T>): Promise<T>;
}
