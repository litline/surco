import { keyOf } from '../../../music/key-of.function';

/**
 * How a record is called in Vitral. Two of the same artist can have the same title, but not the same folder: the second
 * one has its year behind or, without it, a number
 */
export function freeLabel(title: string, released: string | null | undefined, taken: string[]): string {
    const used = new Set(taken.map(keyOf));
    const free = (label: string) => !used.has(keyOf(label));

    if (free(title)) {
        return title;
    }

    const base = released ? `${title} (${released.slice(0, 4)})` : title;

    if (free(base)) {
        return base;
    }

    let number = 2;

    while (!free(`${base} (${number})`)) {
        number += 1;
    }

    return `${base} (${number})`;
}
