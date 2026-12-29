import { looseKeyOf } from '../../../music/key-of.function';

import { IMap, IMapSong, ISongFacts, ITie, Tie } from '../interfaces/map.interface';
import { addTo, either, toUnit } from './vectors.function';

/** How much each kind of tie is worth. Nobody signs with two names by chance */
const TIES: Record<Tie, number> = { person: 0.95, group: 0.8, outside: 0.8, people: 0.8 };
/** How much less two artists have to do without one more song together */
const APART = 0.65;
/** How much what is written says of a song. The decade alone says little */
const KINDS = { genres: 1, moods: 0.8, tags: 0.5, decades: 0.4 };
/** What an artist usually does, when nobody has written what the song is */
const SUPPOSED = 0.6;
/** Of each artist. The rest is noise */
const NEAR = 40;
/** With only one person listening to it, a song is not famous: it would say what that person listens to */
const PEOPLE = 2;

export const wordOf = (kind: keyof typeof KINDS, word: number | string) => `${kind}:${looseKeyOf(String(word))}`;

/** `genres`: what each artist usually does, as it is said outside. Only for the songs without genres */
export function buildMap(facts: ISongFacts[], ties: ITie[], genres = new Map<string, string[]>()): IMap {
    const written = facts.map((song) => wordsOf(song, genres));
    const uses = new Map<string, number>();

    written.forEach((words) => words.forEach((_, word) => addTo(uses, word, 1)));

    const most = Math.log1p(facts.reduce((top, { people }) => Math.max(top, people), PEOPLE));
    const same = new Map<string, IMapSong['words']>();
    /** The songs of a record say the same: it is only written once, and compared once */
    const weigh = (words: Map<string, number>) => {
        const name = [...words].join();
        // What few songs have says more
        const weighed =
            same.get(name) ??
            toUnit(new Map([...words].map(([word, weight]) => [word, weight * Math.log1p(facts.length / uses.get(word)!)])));

        same.set(name, weighed);

        return weighed;
    };
    const songs = facts.map((song, index): IMapSong => ({
        ...song,
        words: weigh(written[index]),
        fame: song.people < PEOPLE ? 0 : Math.log1p(song.people) / most,
    }));
    const byArtist = new Map<string, IMapSong[]>();

    songs.forEach((song) =>
        song.artists.forEach((artist) => {
            const own = byArtist.get(artist);

            if (own) {
                own.push(song);
            } else {
                byArtist.set(artist, [song]);
            }
        }),
    );

    return {
        songs: new Map(songs.map((song) => [song.id, song])),
        byArtist,
        near: nearOf(facts, ties, byArtist),
        spelling: new Map(facts.flatMap((song) => song.genres.map((genre) => [wordOf('genres', genre), genre]))),
    };
}

function wordsOf({ artists, decade, ...song }: ISongFacts, supposed: Map<string, string[]>) {
    const words = new Map<string, number>();

    for (const kind of ['genres', 'moods', 'tags'] as const) {
        song[kind].forEach((word) => words.set(wordOf(kind, word), KINDS[kind]));
    }

    if (!song.genres.length) {
        artists.forEach((artist) =>
            supposed.get(artist)?.forEach((genre) => words.set(wordOf('genres', genre), KINDS.genres * SUPPOSED)),
        );
    }

    if (decade) {
        words.set(wordOf('decades', decade), KINDS.decades);
    }

    return words;
}

function nearOf(facts: ISongFacts[], ties: ITie[], known: Map<string, unknown>) {
    const near = new Map<string, Map<string, number>>();
    const tie = (one: string, other: string, amount: number) => {
        // Of who has nothing to listen to there is nothing to recommend
        if (one === other || !known.has(one) || !known.has(other)) {
            return;
        }

        for (const [from, to] of [
            [one, other],
            [other, one],
        ]) {
            const others = near.get(from) ?? new Map<string, number>();

            near.set(from, others.set(to, either(others.get(to) ?? 0, amount)));
        }
    };

    ties.forEach(({ one, other, kind, amount }) => tie(one, other, TIES[kind] * amount));
    facts.forEach(({ artists }) =>
        artists.forEach((one, index) => artists.slice(index + 1).forEach((other) => tie(one, other, 1 - APART))),
    );

    return new Map(
        [...near].map(([artist, others]) => [
            artist,
            new Map([...others].sort(([, one], [, other]) => other - one).slice(0, NEAR)),
        ]),
    );
}
