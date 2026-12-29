import { IHeard, IMap, ITaste } from '../interfaces/map.interface';
import { addTo, toUnit } from './vectors.function';

/** A heart says more than some plays */
const FAVORITE = 1.5;
const LISTED = 0.5;

/** How much somebody likes a song. The tenth time says less than the second one */
export const likingOf = ({ times, favorite, listed }: IHeard) =>
    Math.log1p(times) + (favorite ? FAVORITE : 0) + (listed ? LISTED : 0);

/** What somebody likes, by what it listens to. Songs that are no longer there do not count */
export function tasteOf({ songs }: IMap, heard: IHeard[]): ITaste {
    const artists = new Map<string, number>();
    const words = new Map<string, number>();

    for (const one of heard) {
        const song = songs.get(one.id);
        const liking = likingOf(one);

        song?.artists.forEach((artist) => addTo(artists, artist, liking / Math.sqrt(song.artists.length)));
        song?.words.forEach((weight, word) => addTo(words, word, liking * weight));
    }

    const most = Math.max(...artists.values(), 0);

    // One that is always playing does not make the others disappear
    return { artists: new Map([...artists].map(([id, sum]) => [id, Math.sqrt(sum / most)])), words: toUnit(words) };
}
