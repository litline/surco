import { looseKeyOf } from './key-of.function';

/** Shorter names are near of too many others: `Mala` and `Maná` */
const SHORT = 5;
const LONG = 12;

/** Letters to change, add or take out to go from one to the other. It stops counting after `most` */
export function distance(one: string, other: string, most = Infinity): number {
    if (Math.abs(one.length - other.length) > most) {
        return most + 1;
    }

    let row = Array.from({ length: other.length + 1 }, (_, index) => index);

    for (let index = 1; index <= one.length; index++) {
        const next = [index];

        for (let place = 1; place <= other.length; place++) {
            next[place] = Math.min(
                row[place] + 1,
                next[place - 1] + 1,
                row[place - 1] + (one[index - 1] === other[place - 1] ? 0 : 1),
            );
        }

        row = next;
    }

    return row[other.length];
}

/** `Extremeduro` and `Extremo Duro` are probably `Extremoduro`. Somebody has to say it */
export function isNear(one: string, other: string): boolean {
    const [a, b] = [looseKeyOf(one), looseKeyOf(other)];
    const long = Math.min(a.length, b.length);

    if (!long || a === b) {
        return !!long;
    }

    const most = long >= LONG ? 2 : 1;

    return long >= SHORT && distance(a, b, most) <= most;
}
