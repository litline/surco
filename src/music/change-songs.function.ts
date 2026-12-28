import { ISongDraft } from './album-draft.interface';
import { keyOf } from './key-of.function';
import { inOrder } from './to-albums.function';

type Words = 'genres' | 'moods' | 'tags';

const has = (words: string[], word: string) => words.some((one) => keyOf(one) === keyOf(word));

/** Puts a song in the place of another one, also of another disc, and numbers them again */
export function moveSong(songs: ISongDraft[], from: number, to: number): ISongDraft[] {
    const moved = [...songs];
    const [song] = moved.splice(from, 1);
    const disc = songs[to].disc;
    const numbers = new Map<number, number>();

    moved.splice(to, 0, { ...song, disc });

    return moved
        .map((one) => {
            const track = (numbers.get(one.disc) ?? 0) + 1;

            numbers.set(one.disc, track);

            return { ...one, track };
        })
        .sort(inOrder);
}

/** The words that every song has */
export const wordsOfAll = (songs: ISongDraft[], kind: Words): string[] =>
    songs[0]?.[kind].filter((word) => songs.every((song) => has(song[kind], word))) ?? [];

/** What is common to the record changes, and what each song has besides stays */
export function setWordsOfAll(songs: ISongDraft[], kind: Words, words: string[]): ISongDraft[] {
    const gone = wordsOfAll(songs, kind).filter((word) => !has(words, word));

    return songs.map((song) => {
        const own = song[kind].filter((word) => !has(gone, word));

        return { ...song, [kind]: [...own, ...words.filter((word) => !has(own, word))] };
    });
}
