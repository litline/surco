/** What the services use, the same inside and outside of a transaction */
export interface IDatabase {
    query<T extends object>(sql: string, params?: unknown[]): Promise<T[]>;
    /** Everything it does is saved, or nothing when it fails */
    transaction<T>(work: (database: IDatabase) => Promise<T>): Promise<T>;
}

export interface IDatabaseService extends IDatabase {
    /** Brings the tables up to date */
    migrate(): Promise<void>;
    /**
     * Calls `told` each time that PostgreSQL says something in a channel. Also when something may have been missed: the
     * connection was lost, or it is a new one
     */
    listen(channel: string, told: () => void): Promise<void>;
    close(): Promise<void>;
}
