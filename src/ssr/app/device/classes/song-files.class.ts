import { partCount, partLength } from '@litline/vitral/transfer';

import { Bytes, ISongFile } from '../interfaces/device.interface';

const ALGORITHM = 'AES-GCM';
/** Different in each part: with the same key, it can not be repeated */
const VECTOR = 12;
/** What each part has of more: the vector and the seal, which says that nobody has touched it */
const EXTRA = VECTOR + 16;
/** Parts that are written at once */
const TOGETHER = 16;

/** A part can not take the place of another one, nor of the one of another song */
const placeOf = (id: string, part: number) => new TextEncoder().encode(`${id}:${part}`);

/** The songs in the private files of the browser. Each part is encrypted apart: any of them can be read alone */
export class SongFiles {
    constructor(private readonly root: () => Promise<FileSystemDirectoryHandle>) {}

    public newKey() {
        return crypto.subtle.generateKey({ name: ALGORITHM, length: 256 }, false, ['encrypt', 'decrypt']);
    }

    /** All of it or nothing: until the end, there is not any file */
    public async write(key: CryptoKey, id: string, { size, partSize }: ISongFile, parts: Bytes[]) {
        const file = await (await this.folder()).getFileHandle(id, { create: true });
        const writer = await file.createWritable();

        try {
            for (let from = 0; from < parts.length; from += TOGETHER) {
                const some = parts.slice(from, from + TOGETHER);

                await writer.write(
                    new Blob(await Promise.all(some.map((bytes, index) => this.close(key, id, from + index, bytes)))),
                );
            }

            await writer.close();
        } catch (error) {
            await writer.abort().catch(() => {});
            await this.delete([id]);
            throw error;
        }

        // Firefox writes less than what it was asked, and says nothing, when there is no room
        if ((await file.getFile()).size !== size + parts.length * EXTRA) {
            await this.delete([id]);
            throw new DOMException('It was not written whole', 'QuotaExceededError');
        }
    }

    public async open(key: CryptoKey, id: string, { size, partSize }: ISongFile) {
        const file = await (await (await this.folder()).getFileHandle(id)).getFile();

        if (file.size !== size + partCount(size, partSize) * EXTRA) {
            throw new Error('It is not whole');
        }

        return async (part: number): Promise<Bytes> => {
            const from = part * (partSize + EXTRA);
            const bytes = await file.slice(from, from + partLength(size, partSize, part) + EXTRA).arrayBuffer();

            return new Uint8Array(
                await crypto.subtle.decrypt(
                    { name: ALGORITHM, iv: bytes.slice(0, VECTOR), additionalData: placeOf(id, part) },
                    key,
                    bytes.slice(VECTOR),
                ),
            );
        };
    }

    public async delete(ids: string[]) {
        const folder = await this.folder();

        await Promise.all(ids.map((id) => folder.removeEntry(id).catch(() => {})));
    }

    /** The ones that nobody has written down: the browser was closed in the middle */
    public async keepOnly(ids: string[]) {
        const known = new Set(ids);
        const others: string[] = [];

        for await (const id of (await this.folder()).keys()) {
            if (!known.has(id)) {
                others.push(id);
            }
        }

        await this.delete(others);
    }

    private async folder() {
        return (await this.root()).getDirectoryHandle('songs', { create: true });
    }

    private async close(key: CryptoKey, id: string, part: number, bytes: Bytes) {
        const iv = crypto.getRandomValues(new Uint8Array(VECTOR));

        return new Blob([
            iv,
            await crypto.subtle.encrypt({ name: ALGORITHM, iv, additionalData: placeOf(id, part) }, key, bytes),
        ]);
    }
}
