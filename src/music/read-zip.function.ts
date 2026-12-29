export interface IZipped {
    name: string;
    /** The folders where it was, from the one that the zip would make */
    path: string;
    content: Blob;
    /** ms since 1970. The same one each time that it is read */
    modified: number;
}

/** It is not a zip, it is broken, or it has a password */
export class ZipError extends Error {}

interface IEntry {
    path: string;
    method: number;
    packed: number;
    size: number;
    start: number;
    modified: number;
}

const END = 0x06054b50;
const END_64 = 0x06064b50;
const LOCATOR_64 = 0x07064b50;
const ENTRY = 0x02014b50;
const LOCAL = 0x04034b50;
/** The end has a comment, of at most this */
const LONGEST_END = 22 + 0xffff;
const TOO_BIG = 0xffffffff;
const STORED = 0;
const DEFLATED = 8;
/** What comes after ASCII in the names of the old zips */
const OLD =
    'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■\u00a0';

const viewOf = async (zip: Blob, from: number, length: number) => new DataView(await zip.slice(from, from + length).arrayBuffer());

function toText(bytes: Uint8Array, isUtf8: boolean) {
    try {
        // Many say nothing, and write it like this anyway
        return new TextDecoder('utf-8', { fatal: !isUtf8 }).decode(bytes);
    } catch {
        return [...bytes].map((byte) => (byte < 128 ? String.fromCharCode(byte) : OLD[byte - 128])).join('');
    }
}

/** They do not say of which country it is: the same one for everybody finds the same file again */
const toTime = (date: number, time: number) =>
    Date.UTC(1980 + (date >> 9), ((date >> 5) & 15) - 1, date & 31, time >> 11, (time >> 5) & 63, (time & 31) * 2);

/** Where the list of files is, and how long it is */
async function findList(zip: Blob) {
    const from = Math.max(0, zip.size - LONGEST_END);
    const view = await viewOf(zip, from, LONGEST_END);
    let place = view.byteLength - 22;

    while (place >= 0 && view.getUint32(place, true) !== END) {
        place--;
    }

    if (place < 0) {
        throw new ZipError('It has no end');
    }

    const [length, start] = [view.getUint32(place + 12, true), view.getUint32(place + 16, true)];

    if (start !== TOO_BIG && length !== TOO_BIG) {
        return { start, length };
    }

    // With more than 4 GB, it is written in another place
    if (place < 20 || view.getUint32(place - 20, true) !== LOCATOR_64) {
        throw new ZipError('It is not whole');
    }

    const end = await viewOf(zip, Number(view.getBigUint64(place - 12, true)), 56);

    if (end.byteLength < 56 || end.getUint32(0, true) !== END_64) {
        throw new ZipError('It is not whole');
    }

    return { start: Number(end.getBigUint64(48, true)), length: Number(end.getBigUint64(40, true)) };
}

/** The sizes that do not fit are at the end, in this order */
function bigSizes(view: DataView, from: number, length: number, sizes: number[]) {
    for (let place = from; place + 4 <= from + length; ) {
        const [id, size] = [view.getUint16(place, true), view.getUint16(place + 2, true)];

        if (id === 1) {
            let next = place + 4;

            return sizes.map((one) => {
                if (one !== TOO_BIG) {
                    return one;
                }

                next += 8;

                return Number(view.getBigUint64(next - 8, true));
            });
        }

        place += 4 + size;
    }

    return sizes;
}

async function readList(zip: Blob): Promise<IEntry[]> {
    const { start, length } = await findList(zip);
    const view = await viewOf(zip, start, length);
    const entries: IEntry[] = [];

    for (let place = 0; place + 46 <= view.byteLength; ) {
        if (view.getUint32(place, true) !== ENTRY) {
            throw new ZipError('It is not whole');
        }

        const [flags, method] = [view.getUint16(place + 8, true), view.getUint16(place + 10, true)];
        const [name, extra, comment] = [28, 30, 32].map((at) => view.getUint16(place + at, true));
        const [size, packed, header] = bigSizes(
            view,
            place + 46 + name,
            extra,
            [24, 20, 42].map((at) => view.getUint32(place + at, true)),
        );

        if (flags & 1) {
            throw new ZipError('It has a password');
        }

        entries.push({
            ...{ method, size, packed, start: header },
            path: toText(new Uint8Array(view.buffer, place + 46, name), !!(flags & 0x800)).replace(/\\/g, '/'),
            modified: toTime(view.getUint16(place + 14, true), view.getUint16(place + 12, true)),
        });
        place += 46 + name + extra + comment;
    }

    return entries;
}

async function open(zip: Blob, { start, packed, size, method }: IEntry): Promise<Blob> {
    const header = await viewOf(zip, start, 30);

    if (header.byteLength < 30 || header.getUint32(0, true) !== LOCAL || ![STORED, DEFLATED].includes(method)) {
        throw new ZipError('It can not be opened');
    }

    const from = start + 30 + header.getUint16(26, true) + header.getUint16(28, true);
    const inside = zip.slice(from, from + packed);
    const content =
        method === STORED
            ? inside
            : await new Response(inside.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob().catch(() => undefined);

    if (content?.size !== size) {
        throw new ZipError('It is not whole');
    }

    return content;
}

/**
 * The files of a zip that are wanted, as if it was a folder. Nothing leaves the device to do it. A zip that is only a
 * folder is that folder; the rest of them are one with the name of the zip
 */
export async function readZip(zip: Blob, zipName: string, isWanted: (name: string) => boolean): Promise<IZipped[]> {
    const entries = (await readList(zip)).filter(({ path }) => {
        const name = path.split('/').at(-1)!;

        // The second copy that Mac leaves
        return name && !name.startsWith('._') && !path.startsWith('__MACOSX/') && isWanted(name);
    });
    const tops = new Set(entries.map(({ path }) => (path.includes('/') ? path.split('/')[0] : '')));
    const root = tops.size === 1 && !tops.has('') ? [] : [zipName.replace(/\.zip$/i, '')];
    const files: IZipped[] = [];

    // One by one: they are whole in memory
    for (const entry of entries) {
        const folders = entry.path.split('/').filter((folder) => folder && folder !== '.' && folder !== '..');

        files.push({
            name: folders.pop()!,
            path: [...root, ...folders].join('/'),
            content: await open(zip, entry),
            modified: entry.modified,
        });
    }

    return files;
}
