import { deflateRawSync } from 'node:zlib';

import { readZip, ZipError } from './read-zip.function';

interface IFile {
    name: string | Uint8Array;
    text: string;
    packed?: boolean;
    flags?: number;
}

/** 14th of April of 1975 is before its time: 1995, at 10:20:30 */
const [DATE, TIME] = [(15 << 9) | (4 << 5) | 14, (10 << 11) | (20 << 5) | 15];

function makeZip(files: IFile[], { big = false, comment = '' } = {}) {
    const pieces: Buffer[] = [];
    const list: Buffer[] = [];
    let place = 0;

    for (const { name, text, packed = true, flags = 0 } of files) {
        const [path, raw] = [Buffer.from(name as string), Buffer.from(text)];
        const data = packed ? deflateRawSync(raw) : raw;
        const local = Buffer.alloc(30);
        const entry = Buffer.alloc(46);
        const sizes = Buffer.alloc(big ? 28 : 0);

        local.writeUInt32LE(0x04034b50, 0);
        local.writeUInt16LE(path.length, 26);
        entry.writeUInt32LE(0x02014b50, 0);
        entry.writeUInt16LE(flags, 8);
        entry.writeUInt16LE(packed ? 8 : 0, 10);
        entry.writeUInt16LE(TIME, 12);
        entry.writeUInt16LE(DATE, 14);
        entry.writeUInt32LE(big ? 0xffffffff : data.length, 20);
        entry.writeUInt32LE(big ? 0xffffffff : raw.length, 24);
        entry.writeUInt16LE(path.length, 28);
        entry.writeUInt16LE(sizes.length, 30);
        entry.writeUInt32LE(big ? 0xffffffff : place, 42);

        if (big) {
            sizes.writeUInt16LE(1, 0);
            sizes.writeUInt16LE(24, 2);
            [raw.length, data.length, place].forEach((size, index) => sizes.writeBigUInt64LE(BigInt(size), 4 + index * 8));
        }

        pieces.push(local, path, data);
        list.push(entry, path, sizes);
        place += 30 + path.length + data.length;
    }

    const whole = Buffer.concat(list);
    const end = Buffer.alloc(22);
    const end64 = Buffer.alloc(big ? 76 : 0);

    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt32LE(whole.length, 12);
    end.writeUInt32LE(big ? 0xffffffff : place, 16);
    end.writeUInt16LE(comment.length, 20);

    if (big) {
        end64.writeUInt32LE(0x06064b50, 0);
        end64.writeBigUInt64LE(BigInt(whole.length), 40);
        end64.writeBigUInt64LE(BigInt(place), 48);
        end64.writeUInt32LE(0x07064b50, 56);
        end64.writeBigUInt64LE(BigInt(place + whole.length), 64);
    }

    return new Blob([Buffer.concat([...pieces, whole, end64, end, Buffer.from(comment)])]);
}

describe('readZip', () => {
    const read = async (zip: Blob, name = '1996 Agíla.zip') =>
        Promise.all(
            (await readZip(zip, name, (one) => /\.(mp3|jpg)$/.test(one))).map(async ({ content, ...one }) => ({ ...one, text: await content.text() })),
        );
    const modified = Date.UTC(1995, 3, 14, 10, 20, 30);

    it.each([{ big: false }, { big: true }, { big: false, comment: 'hello' }])('should open one as its folder, %j', async (options) => {
        const zip = makeZip(
            [
                { name: 'Agíla/', text: '', packed: false },
                { name: 'Agíla/01.mp3', text: 'uno'.repeat(100) },
                { name: 'Agíla/Letras/front.jpg', text: 'image', packed: false },
                { name: 'Agíla/notes.txt', text: 'no' },
                { name: '__MACOSX/Agíla/._01.mp3', text: 'no' },
            ],
            options,
        );

        await expect(read(zip)).resolves.toStrictEqual([
            { name: '01.mp3', path: 'Agíla', modified, text: 'uno'.repeat(100) },
            { name: 'front.jpg', path: 'Agíla/Letras', modified, text: 'image' },
        ]);
    });

    it('should make a folder of the ones that have many things', async () => {
        const zip = makeZip([
            { name: '01.mp3', text: 'a' },
            { name: '../CD2\\01.mp3', text: 'b' },
        ]);

        expect((await read(zip)).map(({ path }) => path)).toStrictEqual(['1996 Agíla', '1996 Agíla/CD2']);
    });

    it('should read the names of the old ones', async () => {
        // `Agíla/ñ.mp3`
        const name = Uint8Array.of(0x41, 0x67, 0xa1, 0x6c, 0x61, 0x2f, 0xa4, 0x2e, 0x6d, 0x70, 0x33);

        await expect(read(makeZip([{ name, text: 'a' }]))).resolves.toMatchObject([{ name: 'ñ.mp3', path: 'Agíla' }]);
    });

    it('should say when it can not be opened', async () => {
        const good = makeZip([{ name: 'a.mp3', text: 'uno'.repeat(100) }]);
        const bytes = new Uint8Array(await good.arrayBuffer());
        const broken = bytes.slice();

        broken.fill(0xff, 36, 40);

        for (const zip of [
            new Blob(['music']),
            new Blob([]),
            new Blob([broken]),
            new Blob([bytes.slice(20)]),
            makeZip([{ name: 'a.mp3', text: 'a', flags: 1 }]),
        ]) {
            await expect(read(zip)).rejects.toBeInstanceOf(ZipError);
        }
    });
});
