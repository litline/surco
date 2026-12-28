import { keyOf } from './key-of.function';

/** `&` and `,` are not here: they are also in the name of a lot of groups */
const JOINED = /\s*[;\0]\s*|\s+(?:feat\.?|ft\.?|featuring)\s+/i;
const GUEST = /\s*[([](?:feat\.?|ft\.?|featuring)\s+([^)\]]+)[)\]]/i;

/** Each name once */
export function uniqueNames(names: string[]): string[] {
    const clean = names.map((name) => name.trim().replace(/\s+/g, ' ')).filter(Boolean);

    return clean.filter((name, index) => clean.findIndex((other) => keyOf(other) === keyOf(name)) === index);
}

/** `Triana feat. Lole` are two */
export const splitArtists = (names: string[]) =>
    uniqueNames(names.flatMap((name) => name.replace(GUEST, ' feat. $1').split(JOINED)));

/** `Abre la puerta (feat. Lole)`: who comes goes with the artists, and not in the title */
export function splitTitle(title: string): { title: string; guests: string[] } {
    const [found, guests] = GUEST.exec(title) ?? [];

    return found && title.trim() !== found.trim()
        ? { title: title.replace(found, '').trim(), guests: splitArtists([guests]) }
        : { title: title.trim(), guests: [] };
}
