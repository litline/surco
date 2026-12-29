import { IMap, ITaste } from '../interfaces/map.interface';
import { addTo, likeness, toUnit } from './vectors.function';

/** Artists that say what somebody likes */
const SEEDS = 60;
/** From here on, two things are of the same kind */
export const ALIKE = 0.35;

/**
 * Who listens to rap and to flamenco has two tastes, not one in the middle. The most listened artist opens the first
 * one, and each of the next ones goes to the closest that there is, or opens another. The biggest ones first
 */
export function groupArtists(map: IMap, { artists }: ITaste): Map<string, number>[] {
    const words = new Map<string, Map<string, number>>();
    const groups: Map<string, number>[] = [];
    const wordsOf = (artist: string) => {
        const known = words.get(artist) ?? summary(map, artist);

        words.set(artist, known);

        return known;
    };

    [...artists]
        .sort(([one, more], [other, less]) => less - more || one.localeCompare(other))
        .slice(0, SEEDS)
        .forEach(([artist, liking]) => {
            let closest: Map<string, number> | undefined;
            let most = ALIKE;

            for (const group of groups) {
                const [first] = group.keys();
                const alike = Math.max(map.near.get(artist)?.get(first) ?? 0, likeness(wordsOf(artist), wordsOf(first)));

                if (alike >= most) {
                    [closest, most] = [group, alike];
                }
            }

            if (closest) {
                closest.set(artist, liking);
            } else {
                groups.push(new Map([[artist, liking]]));
            }
        });

    return groups.sort((one, other) => sizeOf(other) - sizeOf(one));
}

export const sizeOf = (group: Map<string, number>) => [...group.values()].reduce((sum, liking) => sum + liking, 0);

/** What an artist does. Not when: two of the same decade may have nothing in common */
function summary({ byArtist }: IMap, artist: string) {
    const sums = new Map<string, number>();

    byArtist
        .get(artist)
        ?.forEach(({ words }) =>
            words.forEach((weight, word) => word.startsWith('decades:') || addTo(sums, word, weight)),
        );

    return toUnit(sums);
}
