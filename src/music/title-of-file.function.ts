import { distance } from './is-near.function';
import { looseKeyOf } from './key-of.function';
import { stripAds } from './strip-ads.function';

const NUMBER = /^[([]?(?:\d{1,2}[-.])?(\d{1,3})[)\]]?(\s*[-–—._)]+\s*|\s+)(?=\S)/;
/** `2.0.0.8` and `6.000 motivos` */
const DECIMAL = /^[1-9]\d*[.,]\d/;
const DASH = /\s+[-–—]\s+/;
const NO_TITLE = /^(?:track|pista|audio\s?track|canci[oó]n|title|t[ií]tulo)?\s*[-_#]?\s*\d*$/i;
/** Who else plays, or who made it: they go somewhere else, and do not make a title longer */
const PEOPLE = /\s*[([]\s*(?:con|with|feat|ft|featuring|colabora|prod|compuest|mezclad)\b[^()[\]]*[)\]]|\s+(?:feat|ft|featuring)\b.*$/gi;
/** A letter or two are only another way to write it */
const TYPO = 2;

/** `Nega` is `El Nega`. `own` has the keys of the names */
export function isOwn(own: Set<string>, name: string): boolean {
    const key = looseKeyOf(name);

    return own.has(key) || (key.length > 3 && [...own].some((one) => /^(?:el|la|los|las|the)/.test(one) && one.endsWith(key)));
}

export interface IFileTitle {
    title: string;
    track?: number;
}

/** Its name, as somebody would write it */
export const bareName = (fileName: string) =>
    fileName
        .replace(/\.[a-z0-9]{2,5}$/i, '')
        .replace(/_/g, ' ')
        .trim();

/** `Triana - El patio - 04 - Sé de un lugar`: without what the record already says. Nothing when it has no title */
export function titleOfFile(file: string, { artist, title: album, artists = [], track: known }: IAround): IFileTitle | undefined {
    const text = stripAds(file);
    const [found = '', number = '', sign = ''] = (!DECIMAL.test(text) && NUMBER.exec(text)) || [];
    // `400 golpes` is a title, unless it is the song 400
    const isTrack = !!sign.trim() || number.startsWith('0') || Number(number) === known;
    const owners = new Set([artist, ...artists].map(looseKeyOf).filter(Boolean));
    const pieces = text.slice(isTrack ? found.length : 0).split(DASH);
    let track = isTrack ? number : undefined;
    const own = pieces.filter((piece, index) => {
        if (/^\d{1,3}$/.test(piece.trim())) {
            track ??= piece.trim();

            return false;
        }

        // `Green Valley - Semillas`, in `Semillas`: with only two, it can be the song that gives it its name
        const isAlbum = looseKeyOf(piece) === looseKeyOf(album) && (pieces.length > 2 || !index);

        return !isAlbum && !isOwn(owners, piece);
    });
    // The song that gives its name to the record
    const title = (own.length ? own : pieces.slice(-1)).join(' - ').trim();

    return NO_TITLE.test(title) ? undefined : { title, ...(Number(track) && { track: Number(track) }) };
}

interface IAround {
    artist: string;
    /** Of the record */
    title: string;
    artists?: string[];
    track?: number;
}

/**
 * What the name of the file says of a title. `more`: `sol` is `Sol de invierno`. `other`: they do not look alike, and
 * one of them is wrong. `raw` is what the song said before cleaning it
 */
export function compareWithFile(title: string, inFile: string, raw = title): 'more' | 'other' | undefined {
    const [here, there, before] = [title, inFile.replace(PEOPLE, ''), raw].map(looseKeyOf);

    // `Bribriblibli (En el más sucio rincón…)` already says more than its file. And what was cleaned does not come back
    if (!there || here.includes(there) || before.includes(there)) {
        return undefined;
    }

    if (there.includes(here)) {
        // `Orejas al lobo 1` is only another copy of the file
        return /\p{L}/u.test(there.replace(here, '')) ? 'more' : undefined;
    }

    return distance(here, there, TYPO) > TYPO ? 'other' : undefined;
}
