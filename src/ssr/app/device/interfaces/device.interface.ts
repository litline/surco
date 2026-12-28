import { AlbumDetail, ListDetail, Song, ViewDetail } from '@package';

export type Bytes = Uint8Array<ArrayBuffer>;

export interface ISongFile {
    size: number;
    type: string;
    partSize: number;
}

/** A song that is in this device, whole */
export interface ILocalSong extends ISongFile {
    /** Already readable. It fails when what is written is not what was kept */
    part(index: number): Promise<Bytes>;
}

/** Whose is what this device keeps. Only one person for each browser */
export interface IOwner {
    person: { id: string; name: string; email?: string };
    /** It can be used from this page, but nobody can take it out of the browser */
    key: CryptoKey;
    /** Last time that Surco said that this person can listen */
    seenAt: number;
    /** The session ended: it opens when the same person enters again */
    closed?: boolean;
    /** Bytes for what was listened to and nobody asked to keep */
    limit: number;
}

export interface IKeptSong extends ISongFile {
    id: string;
    usedAt: number;
    song: Song;
}

/** What somebody asked to have without network. Its songs may not have arrived yet */
export type Downloadable =
    | { kind: 'album'; detail: AlbumDetail }
    | { kind: 'list'; detail: ListDetail }
    | { kind: 'song'; detail: Song }
    | { kind: 'view'; detail: ViewDetail };

export type DownloadableKind = Downloadable['kind'];

export type ICollection = Downloadable & {
    /** With its kind: `album:<id>` */
    id: string;
    addedAt: number;
    /** Last time that it was compared with the one of the server */
    checkedAt: number;
};
