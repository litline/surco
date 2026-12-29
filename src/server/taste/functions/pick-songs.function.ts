import { IMapSong } from '../interfaces/map.interface';

export interface ICandidate {
    song: IMapSong;
    score: number;
    /** Which of the tastes it is for */
    group?: number;
}

interface IPick {
    count: number;
    /** Of the same artist, at most */
    perArtist: number;
    perAlbum: number;
    /** How much of each taste there should be. They sum 1 */
    shares?: number[];
}

/** How much the shares count, next to how good each song is */
const BALANCE = 0.3;
/** Without it, a taste with no songs yet would be worth infinity */
const SMOOTH = 0.01;

/** When a song does not fit, because of who else sings in it, another one of its record may */
const SPARE = 3;

/**
 * The best ones, without letting the favourite taste take everything: one by one, the best of what is left and of how the
 * list would be with it (Steck, "Calibrated recommendations", RecSys 2018)
 */
export function pickSongs(candidates: ICandidate[], { count, perArtist, perAlbum, shares = [] }: IPick): ICandidate[] {
    const picked: ICandidate[] = [];
    const taken = new Map<string, number>();
    const inside = shares.map(() => 0);
    const fits = ({ song }: ICandidate) =>
        (taken.get(song.album) ?? 0) < perAlbum && song.artists.every((one) => (taken.get(one) ?? 0) < perArtist);
    /** Without shares, all of them are for the same */
    const groupOf = ({ group }: ICandidate) => (shares.length ? group : undefined);
    // Of the songs of a taste, the best one is always the first one that fits: the others do not have to be looked at
    const queues = [undefined, ...shares.keys()].map((group) => ({
        songs: bestOf(
            candidates.filter((one) => groupOf(one) === group),
            perAlbum * SPARE,
        ),
        next: 0,
    }));

    while (picked.length < count) {
        const costs = shares.map((_, group) => distance(shares, inside, group, picked.length + 1));
        let best: (typeof queues)[number] | undefined;
        let most = -Infinity;

        for (const queue of queues) {
            // What does not fit now will not fit later
            while (queue.next < queue.songs.length && !fits(queue.songs[queue.next])) {
                queue.next++;
            }

            const one = queue.songs[queue.next];

            if (one) {
                const group = groupOf(one);
                const cost = group === undefined ? Math.max(0, ...costs) : costs[group];
                const worth = (1 - BALANCE) * one.score - BALANCE * cost;

                if (worth > most) {
                    [best, most] = [queue, worth];
                }
            }
        }

        if (!best) {
            break;
        }

        const one = best.songs[best.next++];

        picked.push(one);
        [one.song.album, ...one.song.artists].forEach((id) => taken.set(id, (taken.get(id) ?? 0) + 1));

        const group = groupOf(one);

        if (group !== undefined) {
            inside[group]++;
        }
    }

    return picked;
}

/** In order. The ones that go behind many of its own record would never fit, and with them it takes much longer */
function bestOf(songs: ICandidate[], perAlbum: number) {
    const albums = new Map<string, ICandidate[]>();

    for (const one of songs) {
        const best = albums.get(one.song.album) ?? [];

        if (best.length < perAlbum) {
            best.push(one);
        } else {
            const worst = best.reduce((place, { score }, index) => (score < best[place].score ? index : place), 0);

            if (best[worst].score < one.score) {
                best[worst] = one;
            }
        }

        albums.set(one.song.album, best);
    }

    return [...albums.values()].flat().sort((one, other) => other.score - one.score);
}

/**
 * Kullback-Leibler, from what somebody likes to what the list would have with one more song of a taste. It counts for each
 * song: for the whole list, a long one would not care about the shares, because one more song changes it very little
 */
function distance(shares: number[], inside: number[], more: number, total: number) {
    const each = shares.reduce((sum, share, group) => {
        const has = (inside[group] + (group === more ? 1 : 0)) / total;

        return share ? sum + share * Math.log(share / ((1 - SMOOTH) * has + SMOOTH * share)) : sum;
    }, 0);

    return each * total;
}
