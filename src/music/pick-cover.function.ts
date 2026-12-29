export interface IImage {
    name: string;
    /** The folder where it was. The one that is inside of a song has the one of the song */
    path: string;
    /** It came inside of a song */
    inside?: boolean;
    width: number;
    height: number;
    /** What identifies its content: two copies have the same */
    print?: string;
}

/** The icon that Windows Media Player leaves in the folders as if it was their cover */
const ICONS = ['fbfb56bb3494'];
const FRONT = /^(cover|front|folder|album|portada|car[aá]tula|frontal|anverso)|(^|[\s._()-])(front|frontal|cover|portada|car[aá]tula|anverso)[\s)]*\d?$/i;
const NOT_FRONT = /(^|[\s._()-])(back|trasera|contraportada|reverso|cd|disc|dvd|inlay|inside|interior|booklet|libreto|matrix|tray)\s*\d*$/i;
/** With more than this nothing is gained: the screens never ask for so much */
const ENOUGH = 1000;

const bare = (name: string) => name.replace(/\.[a-z0-9]{2,5}$/i, '').replace(/_/g, ' ').trim();
const isInside = (path: string, folder: string) => path === folder || !folder || path.startsWith(`${folder}/`);

/** How good it looks: a scan of the whole booklet is big, but it is not a square */
function worthOf({ width, height }: IImage) {
    const [short, long] = [Math.min(width, height), Math.max(width, height)];

    return long ? Math.min(short, ENOUGH) * (short / long) ** 2 : 0;
}

/**
 * The images of a record: the ones of its folders and of what is inside of them, except when that is of another record.
 * `others` are the folders of the rest
 */
export function imagesOf<T extends Pick<IImage, 'path'>>(images: T[], folders: string[], others: string[][]): T[] {
    const depth = (path: string, all: string[]) =>
        Math.max(-1, ...all.filter((folder) => isInside(path, folder)).map(({ length }) => length));

    return images.filter(({ path }) => {
        const mine = depth(path, folders);

        return mine >= 0 && others.every((other) => depth(path, other) <= mine);
    });
}

/** The ones that are in records of different folders. Nobody makes two covers with the same drawing */
export function repeatedPrints(records: { folders: string[]; images: Pick<IImage, 'print'>[] }[]): Set<string> {
    const places = new Map<string, string[][]>();

    for (const { folders, images } of records) {
        for (const print of new Set(images.flatMap((image) => image.print ?? []))) {
            const seen = places.get(print) ?? [];

            // The pieces of a record that was split have the same folder, and it is not another record
            if (!seen.some((other) => other.some((folder) => folders.includes(folder)))) {
                places.set(print, [...seen, folders]);
            }
        }
    }

    return new Set([...places].filter(([, seen]) => seen.length > 1).map(([print]) => print));
}

const isIcon = ({ print }: IImage, repeated: Set<string>) =>
    !!print && (repeated.has(print) || ICONS.some((icon) => print.startsWith(icon)));

/**
 * The best one goes first. `sure`, if it can be chosen without asking anybody. `icon`, if it is not only of this record
 */
export function sortCovers<T extends IImage>(images: T[], repeated = new Set<string>()): (T & { sure: boolean; icon: boolean })[] {
    const files = images.filter(({ inside }) => !inside);
    // Two copies of the same drawing are only one
    const alone = new Set(files.map(({ print }, index) => print ?? index)).size === 1;
    const ranked = images.map((image) => {
        const name = bare(image.name);
        const front = image.inside || (FRONT.test(name) && !NOT_FRONT.test(name));
        const icon = isIcon(image, repeated);
        // Alone, there is no other that can be it
        const sure = !icon && (front || (alone && !NOT_FRONT.test(name)));

        return { ...image, sure, icon };
    });
    const seen = new Set<string>();

    return ranked
        .sort((one, other) => Number(other.sure) - Number(one.sure) || worthOf(other) - worthOf(one))
        .filter(({ print }) => !print || (!seen.has(print) && !!seen.add(print)));
}
