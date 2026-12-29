import { IMap, IMapSong, ITaste } from '../interfaces/map.interface';
import { chances } from './chance.function';
import { either, likenessTo } from './vectors.function';

/**
 * How much each thing weighs. Who it is by says more than what is written on it. The last one makes every day different:
 * without it, what nobody presses would be offered for ever
 */
const WEIGHTS = { artist: 0.55, words: 0.3, fame: 0.05, chance: 0.1 };

/** Up to where a taste arrives: the artists that somebody likes, and the ones that are close to them */
export function reachOf({ near }: IMap, { artists }: ITaste, own = 1): Map<string, number> {
    const reach = new Map([...artists].map(([id, liking]) => [id, liking * own]));

    artists.forEach((liking, id) =>
        near.get(id)?.forEach((closeness, other) => reach.set(other, either(reach.get(other) ?? 0, liking * closeness))),
    );

    return reach;
}

/** How much a song goes with a taste, from 0 to 1. `own`: how much the artists that are already known count */
export function scorer(map: IMap, taste: ITaste, seed: string, own = 1) {
    const reach = reachOf(map, taste, own);
    const alike = likenessTo(taste.words);
    const luck = chances(seed);

    return ({ id, artists, words, fame }: IMapSong) => {
        let artist = 0;

        for (const one of artists) {
            artist = Math.max(artist, reach.get(one) ?? 0);
        }

        return (
            WEIGHTS.artist * artist +
            WEIGHTS.words * alike(words) +
            WEIGHTS.fame * fame +
            WEIGHTS.chance * luck(id)
        );
    };
}
