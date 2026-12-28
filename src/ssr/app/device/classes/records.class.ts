export type Shelf = 'collections' | 'device' | 'songs';

const SHELVES: Shelf[] = ['collections', 'device', 'songs'];

/** What is known of the kept files, in the database of the browser */
export class Records {
    private opening?: Promise<IDBDatabase>;

    public get<T>(shelf: Shelf, key: string): Promise<T | undefined> {
        return this.work<T | undefined>([shelf], 'readonly', (of) => of(shelf).get(key));
    }

    public all<T>(shelf: Shelf): Promise<T[]> {
        return this.work<T[]>([shelf], 'readonly', (of) => of(shelf).getAll());
    }

    public async put(shelf: Shelf, key: string, value: unknown) {
        await this.work([shelf], 'readwrite', (of) => of(shelf).put(value, key));
    }

    public async delete(shelf: Shelf, keys: string[]) {
        await this.work([shelf], 'readwrite', (of) => keys.map((key) => of(shelf).delete(key)).at(-1));
    }

    /** Everything, or nothing */
    public async clear() {
        await this.work(SHELVES, 'readwrite', (of) => SHELVES.map((shelf) => of(shelf).clear()).at(-1));
    }

    /** It is done when the browser has written it, and not before */
    private async work<T>(
        shelves: Shelf[],
        mode: IDBTransactionMode,
        ask: (of: (shelf: Shelf) => IDBObjectStore) => IDBRequest | undefined,
    ): Promise<T> {
        const database = await (this.opening ??= this.open());

        return new Promise((resolve, reject) => {
            const transaction = database.transaction(shelves, mode);
            const request = ask((shelf) => transaction.objectStore(shelf));

            transaction.oncomplete = () => resolve(request?.result as T);
            transaction.onabort = () => reject(transaction.error);
        });
    }

    private open() {
        return new Promise<IDBDatabase>((resolve, reject) => {
            const request = indexedDB.open('surco', 1);

            request.onupgradeneeded = () => SHELVES.forEach((shelf) => request.result.createObjectStore(shelf));
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        }).catch((error: unknown) => {
            this.opening = undefined;
            throw error;
        });
    }
}
