import {
    AlbumCreate,
    AlbumOrder,
    AlbumUpdate,
    ArtistNames,
    ArtistNamesUpdate,
    ArtistSplit,
    Catalog,
    CatalogAlbumDetail,
    CatalogView,
    CoverWrite,
    PhotoWrite,
    ViewCreate,
    ViewUpdate,
    Vocabulary,
} from '../../../package';

/** What who keeps the catalogue sees */
export interface ICatalogService {
    all(): Promise<Catalog>;
    album(id: string): Promise<CatalogAlbumDetail>;
    vocabulary(): Promise<Omit<Vocabulary, 'suggestions'>>;
}

/** Changes in the records. They are saved here first, and then written in Vitral */
export interface IAlbumService {
    /** Returns its id */
    create(userId: string, album: AlbumCreate): Promise<string>;
    update(userId: string, id: string, changes: AlbumUpdate): Promise<void>;
    setState(userId: string, id: string, order: AlbumOrder): Promise<void>;
    setCover(userId: string, id: string, cover: CoverWrite): Promise<void>;
    /** One song, although its record is published */
    withdrawTrack(userId: string, id: string, withdrawn: boolean): Promise<void>;
}

/** The views of the first screen, and the photos of the artists */
export interface IViewService {
    /** Also the ones with no songs, in order */
    all(): Promise<CatalogView[]>;
    one(id: string): Promise<CatalogView>;
    /** Returns its id */
    create(userId: string, view: ViewCreate): Promise<string>;
    update(userId: string, id: string, changes: ViewUpdate): Promise<void>;
    setCover(userId: string, id: string, image: PhotoWrite): Promise<void>;
    setPhoto(userId: string, artistId: string, image: PhotoWrite): Promise<{ photoId: string }>;
    sort(ids: string[]): Promise<void>;
    /** Writes in Vitral the ones whose filter means something else now */
    refresh(): Promise<void>;
    /** Its songs stay */
    delete(userId: string, id: string): Promise<void>;
}

/** Who is who: other names of an artist, the artists that are one person, and the groups */
export interface IArtistNamesService {
    one(id: string): Promise<ArtistNames>;
    /** All of it, as it will be. With `join`, a name can be the one of another artist, which becomes this one */
    update(userId: string, id: string, names: ArtistNamesUpdate): Promise<void>;
    /** Gives some of its records to another one with the same name. Returns the id of who has them now */
    split(userId: string, id: string, split: ArtistSplit): Promise<string>;
}

/** How the artists are called in Vitral */
export interface IArtistTagService {
    /** Leaves them as they are now. There is only something to do the first time after the change */
    settle(): Promise<void>;
}

/** A song, or a file that is in no record */
export interface IFileService {
    trash(userId: string, id: string): Promise<void>;
    restore(userId: string, id: string): Promise<void>;
}

/** Writes in Vitral what has changed here */
export interface ISyncService {
    /** Everything that is left of a record. When it fails it is written why, and it will be tried again */
    run(albumId: string): Promise<void>;
    /** The ones whose turn has arrived */
    retry(): Promise<void>;
    /** Listeners stop seeing these songs, now */
    hide(ids: string[]): Promise<void>;
}

/** Surco and Vitral are two different places: this is what keeps them equal */
export interface ICheckService {
    /** Compares them. What is only there is offered, and what is only here is marked */
    compare(): Promise<void>;
    /** Deletes what is of no use anymore: old weeks, names that nobody has, and the trash of a month ago */
    clean(): Promise<void>;
}
