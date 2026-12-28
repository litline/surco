import { ISongDraft } from './album-draft.interface';
import { moveSong, setWordsOfAll, wordsOfAll } from './change-songs.function';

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
});
