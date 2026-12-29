import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import { inOrder } from './in-order.function';
import { keyOf } from './key-of.function';
import { uniqueNames } from './split-artists.function';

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

export interface IPartialWord {
    word: string;
    /** Songs that have it */
    count: number;
}

/** The ones that only some of them have */
export function wordsOfSome(songs: ISongDraft[], kind: Words): IPartialWord[] {
    const words = new Map<string, IPartialWord>();

    for (const word of songs.flatMap((song) => song[kind])) {
        words.set(keyOf(word), { word: words.get(keyOf(word))?.word ?? word, count: (words.get(keyOf(word))?.count ?? 0) + 1 });
    }

    return [...words.values()].filter(({ count }) => count < songs.length);
}

/** Every song has it, or none of them */
export const setWord = (songs: ISongDraft[], kind: Words, word: string, on: boolean): ISongDraft[] =>
    songs.map((song) =>
        has(song[kind], word) === on
            ? song
            : { ...song, [kind]: on ? [...song[kind], word] : song[kind].filter((one) => keyOf(one) !== keyOf(word)) },
    );

/** The year of every song, when it is the same one */
export const yearOfAll = (songs: ISongDraft[]): number | undefined =>
    songs.every(({ year }) => year === songs[0].year) ? songs[0]?.year : undefined;

/** The ones that nobody has written. The others may have been recorded before their record */
export const fillYears = (songs: ISongDraft[], year: number): ISongDraft[] => songs.map((song) => ({ ...song, year: song.year ?? year }));

export const setYearOfAll = (songs: ISongDraft[], year?: number): ISongDraft[] => songs.map((song) => ({ ...song, year }));

/** Of the folder and the songs, the year that is right. The songs that did not say any of them stay as they are */
export function chooseYear(album: IAlbumDraft, year: string): IAlbumDraft {
    const wrong = [album.years?.folder, album.years?.songs, undefined];

    return {
        ...album,
        released: album.released.startsWith(year) ? album.released : year,
        songs: album.songs.map((song) => (wrong.includes(song.year?.toString()) ? { ...song, year: Number(year) } : song)),
        years: undefined,
    };
}

/** In the record and in all of its songs. `Extremeduro` was `Extremoduro` */
export function renameArtist(album: IAlbumDraft, from: string, to: string): IAlbumDraft {
    const isIt = (name: string) => keyOf(name) === keyOf(from);

    return {
        ...album,
        artist: isIt(album.artist) ? to : album.artist,
        songs: album.songs.map((song) =>
            song.artists.some(isIt)
                ? { ...song, artists: uniqueNames(song.artists.map((name) => (isIt(name) ? to : name))) }
                : song,
        ),
    };
}

/** What is common to the record changes, and what each song has besides stays */
export function setWordsOfAll(songs: ISongDraft[], kind: Words, words: string[]): ISongDraft[] {
    const gone = wordsOfAll(songs, kind).filter((word) => !has(words, word));

    return songs.map((song) => {
        const own = song[kind].filter((word) => !has(gone, word));

        return { ...song, [kind]: [...own, ...words.filter((word) => !has(own, word))] };
    });
}
