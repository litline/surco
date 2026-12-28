import { partCount } from '@litline/vitral/transfer';

import { Bytes } from '../../device/interfaces/device.interface';

/** SHA-256 */
export const HASH = 32;
/** Parts that are read at once: a song has hundreds of them */
const TOGETHER = 16;

export const hashOf = async (bytes: Bytes): Promise<Bytes> => new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));

export const hexOf = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');

/**
 * The SHA-256 of each part, one after the other. The one of all of them is what the song is, which Surco knows: with it,
 * whoever gives the list can not change it, and then each part is looked at as it arrives
 */
export async function hashesOf(total: number, read: (part: number) => Bytes | Promise<Bytes>) {
    const hashes = new Uint8Array(total * HASH);

    for (let from = 0; from < total; from += TOGETHER) {
        await Promise.all(
            Array.from({ length: Math.min(TOGETHER, total - from) }, async (_, index) =>
                hashes.set(await hashOf(await read(from + index)), (from + index) * HASH),
            ),
        );
    }

    return hashes;
}

/** What a song is, once all of it is here */
export const printOf = async (size: number, partSize: number, parts: Bytes[]) =>
    hexOf(await hashOf(await hashesOf(partCount(size, partSize), (part) => parts[part])));
