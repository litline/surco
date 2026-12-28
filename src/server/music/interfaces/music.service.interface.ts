import {
    Album,
    AlbumDetail,
    ArtistDetail,
    ArtistSummary,
    Filters,
    Habit,
    HabitSummary,
    Home,
    SearchResults,
    Song,
    SongFilter,
    SongOrder,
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
    songs(filter: SongFilter, order?: SongOrder): Promise<Songs>;
    view(id: string): Promise<ViewDetail>;
    /** The ones of these that are still published, in any order */
    available(ids: string[]): Promise<Song[]>;
    filters(): Promise<Filters>;
    search(text: string): Promise<SearchResults>;
}

/** Lists of each person that come from what it listens to */
export interface IHabitService {
    /** The ones with enough songs */
    all(userId: string): Promise<HabitSummary[]>;
    one(userId: string, habit: Habit): Promise<Songs>;
}

export interface IListenService {
    /** Permission for this person to ask for the parts of a song. It fails when it is not published */
    download(userId: string, id: string): Promise<TrackDownload>;
    /** It has listened to it */
    play(userId: string, id: string): Promise<void>;
}
