import { isNear } from './is-near.function';
import { looseKeyOf } from './key-of.function';

export interface IMatchable {
    title: string;
    disc: number;
    track?: number;
    /** Seconds */
    duration?: number;
}

/** Seconds between two copies of the same recording */
const CLOSE = 4;

const isPlace = (one: IMatchable, other: IMatchable) => one.disc === other.disc && one.track === other.track;
export const isAsLong = ({ duration: one }: IMatchable, { duration: other }: IMatchable) =>
    !!one && !!other && Math.abs(one - other) <= CLOSE;
const isCalled = (one: IMatchable, other: IMatchable) =>
    looseKeyOf(one.title) === looseKeyOf(other.title) && looseKeyOf(one.title) !== '';

/** From the surest to the least. Only its place says nothing: a record without a song has the rest in another one */
const RULES: ((one: IMatchable, other: IMatchable) => boolean)[] = [
    (one, other) => isPlace(one, other) && isCalled(one, other),
    (one, other) => isCalled(one, other) && isAsLong(one, other),
    (one, other) => isPlace(one, other) && isAsLong(one, other),
    isCalled,
    (one, other) => isNear(one.title, other.title) && (isAsLong(one, other) || isPlace(one, other)),
];

/** Which one of the others is each song, by its place in the list. Each one is only one */
export function matchSongs(songs: IMatchable[], others: IMatchable[]): (number | undefined)[] {
    const found = songs.map((): number | undefined => undefined);
    const taken = new Set<number>();

    for (const isSame of RULES) {
        songs.forEach((song, index) => {
            if (found[index] === undefined) {
                const place = others.findIndex((other, at) => !taken.has(at) && isSame(song, other));

                if (place >= 0) {
                    found[index] = place;
                    taken.add(place);
                }
            }
        });
    }

    return found;
}

/** From 0 to 1, how much of both is the same. The songs that last the same say more than their names */
export function likeness(songs: IMatchable[], others: IMatchable[]): number {
    const points = matchSongs(songs, others).reduce<number>(
        (sum, place, index) => sum + (place === undefined ? 0 : isAsLong(songs[index], others[place]) ? 1 : 0.5),
        0,
    );

    return points / (Math.max(songs.length, others.length) || 1);
}
