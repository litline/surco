import { Import, Imports, ImportUpdate } from '../../../package';

/** The line of links. Here nothing is downloaded: a program that is apart takes them, one by one (`surco work`) */
export interface IImportService {
    all(): Promise<Imports>;
    /** Returns how many were not there */
    add(userId: string, urls: string[]): Promise<number>;
    /** To the line again */
    retry(id: string): Promise<void>;
    delete(id: string): Promise<void>;
    /** Takes the first one that waits, or one that somebody left halfway */
    next(): Promise<Import | undefined>;
    /** `userId`: who made the drafts */
    update(userId: string, id: string, changes: ImportUpdate): Promise<void>;
}
