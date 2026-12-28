import { IConnection, partCount, PartError, partLength } from '@litline/vitral/transfer';

import { TrackDownload } from '@package';

import { Bytes } from '../../device/interfaces/device.interface';

import { HASH, hashOf, hexOf } from '../functions/hashes-of.function';
import { ISongGiver } from '../interfaces/sharing.interface';

/** What a device is asked for before any part: the SHA-256 of all of them */
export const HASHES = -1;
/** ms for each answer */
const PATIENCE = 5000;
/** Bytes per second: what a song in FLAC needs to not stop. A slower device does not help */
const SLOWEST = 128 * 1024;
/** The first moment says nothing */
const TRIAL = 3000;

/** Takes a song from another device, without trusting it */
export class SongTaker implements ISongGiver {
    private readonly since = Date.now();
    private bytes = 0;
    private slow = false;

    private constructor(
        private readonly connection: IConnection,
        private readonly song: string,
        private readonly pass: TrackDownload,
        private readonly hashes: Bytes,
    ) {}

    /** Fails when it does not have the song that Surco knows. The connection is closed then */
    public static async open(connection: IConnection, song: string, pass: TrackDownload) {
        try {
            const length = partCount(pass.size, pass.partSize) * HASH;
            const hashes = await inTime(connection.get({ token: song, part: HASHES, onBytes: () => {} }, length));

            if (hexOf(await hashOf(hashes)) !== pass.print) {
                throw new PartError('CORRUPT');
            }

            return new SongTaker(connection, song, pass, hashes);
        } catch (error) {
            connection.close();
            throw error;
        }
    }

    public async get(part: number) {
        if (this.slow) {
            throw new Error('It is too slow');
        }

        const { size, partSize } = this.pass;
        const request = { token: this.song, part, onBytes: () => {} };
        const bytes = await inTime(this.connection.get(request, partLength(size, partSize, part)));

        if (hexOf(await hashOf(bytes)) !== hexOf(this.hashes.subarray(part * HASH, (part + 1) * HASH))) {
            throw new PartError('CORRUPT');
        }

        const passed = Date.now() - this.since;

        this.bytes += bytes.length;

        if (passed > TRIAL && (this.bytes * 1000) / passed < SLOWEST) {
            this.slow = true;
        }

        return bytes;
    }

    public close() {
        this.connection.close();
    }
}

function inTime<T>(work: Promise<T>) {
    let timer: ReturnType<typeof setTimeout>;
    const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('It takes too long')), PATIENCE);
    });

    return Promise.race([work, late]).finally(() => clearTimeout(timer));
}
