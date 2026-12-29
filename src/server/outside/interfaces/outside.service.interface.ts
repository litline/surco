import { AlbumType, Edition, EditionQuery, Homonyms, HomonymsQuery, Suggestion } from '../../../package';

/** A record as MusicBrainz has it */
export interface IFound {
    id: string;
    title: string;
    artist?: { id: string; name: string };
    type?: AlbumType;
    /** The first time */
    released?: string;
    /** The most voted ones first */
    genres: string[];
}

export interface IWanted {
    title: string;
    /** All the ways to call who plays it */
    artists: string[];
}

/** Whose is a song, and one of the records where it is */
export interface IOwner {
    artist: string;
    release: string;
}

/** With all its songs */
export interface IWantedEdition extends IWanted {
    songs: EditionQuery['songs'];
}

/** Who knows about music. None of them asks who we are, except for an address to write to */
export interface ISourcesService {
    /** There is an address to give */
    readonly ready: boolean;
    /** Whose these songs are, in the same order. Nothing of the ones that nobody knows, or that may be of another one */
    ownersOf(songs: IWanted[]): Promise<(IOwner | undefined)[]>;
    /** By one of its editions */
    recordOf(release: string): Promise<IFound | undefined>;
    /** By its name: the one that is the same without any doubt */
    record(wanted: IWanted): Promise<IFound | undefined>;
    /** The one that is most like it, with its songs */
    edition(wanted: IWantedEdition): Promise<Edition | undefined>;
    /** Of many artists at once. Each genre, with its name in English and in Spanish */
    genresOf(artists: string[]): Promise<Map<string, string[][]>>;
    /** Who is listened to by the same people */
    like(artist: string): Promise<{ id: string; name: string; score: number }[]>;
}

/** What is said outside of what is in the catalogue. It never changes anything of it */
export interface IOutsideService {
    readonly ready: boolean;
    /** Asks about some of the artists that nobody has asked about yet */
    learn(): Promise<void>;
    /** What could be written on a record */
    suggest(albumId: string): Promise<Suggestion | undefined>;
    /** The edition that a record is, although it is not in the catalogue yet */
    compare(album: EditionQuery): Promise<Edition | undefined>;
    /** Of some records that are not here yet, the ones whose songs are of another artist with the same name */
    homonyms(records: HomonymsQuery['records']): Promise<Homonyms['others']>;
}
