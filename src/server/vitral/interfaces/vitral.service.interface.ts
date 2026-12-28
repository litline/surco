import type { NodeAccess, UploadCreate, VitralFile } from '@litline/vitral';

import { Upload } from '../../../package';

/** Which files are in a folder, with the names of the tags */
export interface IRule {
    /** Every group has to be met. With one tag of it is enough */
    all: string[][];
    none?: string[];
}

export interface IFolderWrite {
    /** The one it had, if it had any */
    id?: string | null;
    name: string;
    parentId?: string | null;
    rule: IRule;
}

export interface IFileChange {
    name?: string;
    /** Ids of tags */
    add?: number[];
    remove?: number[];
}

/** What a browser needs to ask the transfer service for a file */
export interface IDownload {
    size: number;
    type: string;
    partSize: number;
    token: string;
    expiresAt: string;
    tagIds: number[];
}

export type NewFile = Pick<UploadCreate, 'metadata' | 'modifiedAt' | 'name' | 'path' | 'size' | 'type'>;

/** Everything there is of Surco in Vitral */
export interface IInventory {
    files: Map<string, VitralFile>;
    trash: Map<string, VitralFile>;
    /** Ids of what has not finished uploading */
    uploads: Set<string>;
}

/**
 * The only thing that knows how Vitral is. Every change can be repeated: what is already done stays as it is. It fails
 * with an `HTTPError`
 */
export interface IVitralService {
    /** Ids of the tags with these names, in the same order. The ones that do not exist are created */
    tags(names: string[]): Promise<number[]>;
    /** Ids of the ones that start like this, with their whole name */
    tagsLike(start: string): Promise<Map<number, string>>;
    /** Everywhere at once. Nothing happens when there is none */
    renameTag(from: string, to: string): Promise<void>;
    /** `false` when a folder needs it */
    deleteTag(id: number): Promise<boolean>;
    /** Names that no file has */
    unusedTags(): Promise<Map<number, string>>;

    /** Leaves the folder as it is asked. Returns its id */
    folder(folder: IFolderWrite): Promise<string>;
    deleteFolder(id: string): Promise<void>;
    /** How many files there are in each folder, by its id */
    counts(): Promise<Map<string, number>>;
    /** Ids of the files that are in a folder now */
    filesIn(folderId: string): Promise<string[]>;
    /** The ones that would be in a folder like this, without creating it. The newest first, and 1000 at most unless it is `whole` */
    search(rule: IRule, whole?: boolean): Promise<string[]>;

    change(ids: string[], change: IFileChange): Promise<void>;
    trash(ids: string[]): Promise<void>;
    restore(ids: string[]): Promise<void>;
    inventory(): Promise<IInventory>;

    /** For a person: what is signed is only of use in its connections */
    createUpload(person: string, file: NewFile): Promise<Upload>;
    /** Also when it was already complete */
    completeUpload(id: string): Promise<VitralFile>;
    cancelUpload(id: string): Promise<void>;
    /** Also for a person, in small parts: it has to start to play with the first one */
    download(person: string, id: string): Promise<IDownload>;
    /** Gives an offer of WebRTC and takes the answer */
    connect(person: string, sdp: string): Promise<{ sdp: string }>;
    /** The same with QUIC: where it is, and the permission of that device */
    node(person: string, endpoint: string): Promise<NodeAccess>;
    stunUrls(): Promise<string[]>;
    /** Bytes that Surco can keep, and how many still fit. Nothing when Vitral does not say it */
    quota(): Promise<{ limit: number; free: number } | undefined>;
}
