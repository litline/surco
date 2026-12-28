import { Records } from '../src/ssr/app/device/classes/records.class';
import { SongFiles } from '../src/ssr/app/device/classes/song-files.class';

/** The database of the browser, which jsdom does not have. What is written is a copy, as there */
export function getRecords(): Pick<Records, keyof Records> & { shelves: Map<string, unknown> } {
    const shelves = new Map<string, unknown>();
    const copy = <T>(value: T) => (value && typeof value === 'object' ? ({ ...value } as T) : value);

    return {
        shelves,
        get: async <T>(shelf: string, key: string) => copy(shelves.get(`${shelf} ${key}`)) as T | undefined,
        all: async <T>(shelf: string) =>
            [...shelves].filter(([key]) => key.startsWith(`${shelf} `)).map(([, value]) => copy(value) as T),
        put: async (shelf, key, value) => void shelves.set(`${shelf} ${key}`, copy(value)),
        delete: async (shelf, keys) => keys.forEach((key) => shelves.delete(`${shelf} ${key}`)),
        clear: async () => shelves.clear(),
    };
}

/** The private files of the browser, with as much room as it is told */
export function getDisk() {
    const files = new Map<string, Blob>();
    const disk = { files, room: Infinity, silent: false };
    const folder = {
        getDirectoryHandle: async () => folder,
        getFileHandle: async (name: string, { create = false } = {}) => {
            if (!create && !files.has(name)) {
                throw new DOMException('It is not there', 'NotFoundError');
            }

            return {
                getFile: async () => files.get(name) ?? new Blob([]),
                createWritable: async () => {
                    const parts: Blob[] = [];
                    let size = 0;

                    return {
                        write: async (part: Blob) => {
                            size += part.size;

                            if (size <= disk.room) {
                                parts.push(part);
                            } else if (!disk.silent) {
                                throw new DOMException('There is no room', 'QuotaExceededError');
                            }
                        },
                        close: async () => void files.set(name, new Blob(parts)),
                        abort: async () => {},
                    };
                },
            };
        },
        removeEntry: async (name: string) => void files.delete(name),
        keys: () => files.keys(),
    };

    return { ...disk, disk, root: async () => folder as unknown as FileSystemDirectoryHandle };
}

/** Everything that the device needs to keep something */
export function getDeviceParts() {
    const records = getRecords();
    const { disk, files: written, root } = getDisk();
    const covers = { keepOnly: vi.fn(async () => {}), clear: vi.fn(async () => {}) };

    return { disk, written, shelves: records.shelves, parts: { records, files: new SongFiles(root), covers } };
}
