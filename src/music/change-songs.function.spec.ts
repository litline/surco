import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import {
    chooseYear,
    moveSong,
    renameArtist,
    setWord,
    setWordsOfAll,
    fillYears,
    setYearOfAll,
    wordsOfAll,
    wordsOfSome,
    yearOfAll,
} from './change-songs.function';

const song = (title: string, disc: number, track?: number, genres: string[] = []): ISongDraft => ({
    ...{ key: title, fileName: title, title, artists: [], disc, track, genres, moods: [], tags: [] },
});
const places = (songs: ISongDraft[]) => songs.map(({ title, disc, track }) => `${title}${disc}-${track}`);

describe('moveSong', () => {
    const songs = [song('A', 1, 1), song('B', 1, 2), song('C', 1), song('D', 2, 1)];

    it('should number them again', () => {
        expect(places(moveSong(songs, 2, 0))).toStrictEqual(['C1-1', 'A1-2', 'B1-3', 'D2-1']);
        expect(places(moveSong(songs, 0, 1))).toStrictEqual(['B1-1', 'A1-2', 'C1-3', 'D2-1']);
    });

    it('should take it to another disc', () => {
        expect(places(moveSong(songs, 0, 3))).toStrictEqual(['B1-1', 'C1-2', 'D2-1', 'A2-2']);
    });
});

describe('words of the whole record', () => {
    const songs = [song('A', 1, 1, ['Rock', 'Pop']), song('B', 1, 2, ['rock'])];

    it('should be the ones that every song has', () => {
        expect(wordsOfAll(songs, 'genres')).toStrictEqual(['Rock']);
        expect(wordsOfAll([], 'genres')).toStrictEqual([]);
    });

    it('should change without touching what each song has besides', () => {
        expect(setWordsOfAll(songs, 'genres', ['Folk']).map(({ genres }) => genres)).toStrictEqual([
            ['Pop', 'Folk'],
            ['Folk'],
        ]);
    });

    it('should also know the ones that only some of them have', () => {
        expect(wordsOfSome(songs, 'genres')).toStrictEqual([{ word: 'Pop', count: 1 }]);
        expect(setWord(songs, 'genres', 'pop', true).map(({ genres }) => genres)).toStrictEqual([['Rock', 'Pop'], ['rock', 'pop']]);
        expect(setWord(songs, 'genres', 'pop', false).map(({ genres }) => genres)).toStrictEqual([['Rock'], ['rock']]);
    });
});

describe('years and artists of the whole record', () => {
    const songs = [song('A', 1, 1), song('B', 1, 2)];

    it('should be one when every song has the same', () => {
        expect(yearOfAll(setYearOfAll(songs, 1996))).toBe(1996);
        expect(yearOfAll([...setYearOfAll(songs, 1996), song('C', 1, 3)])).toBeUndefined();
        expect(yearOfAll([])).toBeUndefined();
        expect(fillYears([{ ...songs[0], year: 1987 }, songs[1]], 1996).map(({ year }) => year)).toStrictEqual([1987, 1996]);
    });

    it('should choose between the folder and the songs', () => {
        const [a, b] = setYearOfAll(songs, 2000);
        const album = {
            ...{ released: '2000-05-01', years: { folder: '1996', songs: '2000' } },
            songs: [a, { ...b, year: 1987 }, song('C', 1, 3)],
        } as IAlbumDraft;

        expect(chooseYear(album, '1996')).toMatchObject({ released: '1996', years: undefined, songs: [{ year: 1996 }, { year: 1987 }, { year: 1996 }] });
        expect(chooseYear(album, '2000')).toMatchObject({ released: '2000-05-01', songs: [{ year: 2000 }, { year: 1987 }, { year: 2000 }] });
    });

    it('should change an artist everywhere', () => {
        const album = { artist: 'Extremeduro', songs: [{ ...songs[0], artists: ['extremeduro', 'Extremoduro'] }, { ...songs[1], artists: ['Lole'] }] };

        expect(renameArtist(album as IAlbumDraft, 'Extremeduro', 'Extremoduro')).toMatchObject({
            ...{ artist: 'Extremoduro', songs: [{ artists: ['Extremoduro'] }, { artists: ['Lole'] }] },
        });
    });
});
