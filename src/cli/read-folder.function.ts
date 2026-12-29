import { openAsBlob } from 'node:fs';
import { readdir, stat } from 'node:fs/promises';
import { basename, join, resolve } from 'node:path';

import { IMusicFile } from '../music/music-file.interface';

/**
 * Its files, as a browser gives them when the folder is chosen: they are not read until somebody asks for their bytes.
 * Hidden ones and links are left out: a link can go anywhere
 */
export async function readFolder(folder: string, isWanted: (name: string) => boolean): Promise<IMusicFile[]> {
    const root = resolve(folder);
    const walk = async (place: string, path: string): Promise<IMusicFile[]> => {
        const entries = (await readdir(place, { withFileTypes: true }))
            .filter(({ name }) => !name.startsWith('.'))
            .sort((one, other) => one.name.localeCompare(other.name, undefined, { numeric: true }));
        const found: IMusicFile[] = [];

        for (const entry of entries) {
            const where = join(place, entry.name);

            if (entry.isDirectory()) {
                found.push(...(await walk(where, `${path}/${entry.name}`)));
            } else if (entry.isFile() && isWanted(entry.name)) {
                const lastModified = Math.floor((await stat(where)).mtimeMs);

                found.push({ file: new File([await openAsBlob(where)], entry.name, { lastModified }), path });
            }
        }

        return found;
    };

    return walk(root, basename(root));
}
