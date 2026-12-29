import { IMusicFile } from './music-file.interface';
import { readZip } from './read-zip.function';

const isZip = ({ file }: IMusicFile) => /\.zip$/i.test(file.name) || file.type === 'application/zip';
const TYPES: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif' };

/**
 * Puts what is inside of each zip in its place, as if it was a folder. The ones that can not be opened are told by
 * their names, and the rest go on
 */
export async function openZips(
    picked: IMusicFile[],
    isWanted: (name: string) => boolean,
    onOpen: (name: string) => void,
): Promise<{ files: IMusicFile[]; broken: string[] }> {
    const files: IMusicFile[] = [];
    const broken: string[] = [];

    for (const one of picked) {
        if (!isZip(one)) {
            files.push(one);
            continue;
        }

        onOpen(one.file.name);

        try {
            const inside = await readZip(one.file, one.file.name, isWanted);

            files.push(
                ...inside.map(({ name, path, content, modified }) => ({
                    file: new File([content], name, {
                        lastModified: modified,
                        type: TYPES[name.split('.').at(-1)!.toLowerCase()] ?? '',
                    }),
                    path: [one.path, path].filter(Boolean).join('/'),
                })),
            );
        } catch {
            broken.push(one.file.name);
        }
    }

    return { files, broken };
}
