import { ISongFacts, ITie } from '../interfaces/map.interface';
import { buildMap, wordOf } from './build-map.function';
import { chances } from './chance.function';
import { groupArtists } from './group-artists.function';
import { ICandidate, pickSongs } from './pick-songs.function';
import { similarTo } from './similar-to.function';
import { suggest } from './suggest.function';
import { tasteOf } from './taste-of.function';

const song = (id: string, artist: string, genre?: string, more: Partial<ISongFacts> = {}): ISongFacts => ({
    ...{ id, album: `${artist} ${id.at(-2)}`, artists: [artist], genres: genre ? [genre] : [], moods: [], tags: [] },
    ...{ decade: null, coverId: null, people: 0 },
    ...more,
});
/** Some songs of each artist, each ten in another record */
const by = (artist: string, genre: string | undefined, many = 20) =>
    Array.from({ length: many }, (_, index) => song(`${artist}-${String(index).padStart(2, '0')}`, artist, genre));
const heard = (id: string, times = 1) => ({ id, times, favorite: false, listed: false });
const tie = (one: string, other: string, kind: ITie['kind'] = 'outside', amount = 1): ITie => ({ one, other, kind, amount });
const artistsIn = (ids: string[]) => ids.map((id) => id.split('-')[0]);
const countOf = (ids: string[], artists: string[]) => artistsIn(ids).filter((one) => artists.includes(one)).length;

const chance = chances('');

describe('The map of the music', () => {
    it('should give more to what few songs have', () => {
        const map = buildMap(
            [
                song('a', 'Ana', 'Rock', { moods: ['Triste'] }),
                song('b', 'Ana', 'rock'),
                song('c', 'Eva', 'Rock'),
                song('d', 'Eva'),
            ],
            [],
        );
        const { words } = map.songs.get('a')!;

        expect(Math.hypot(...words.values())).toBeCloseTo(1);
        // Written in another way, it is the same genre
        expect(map.songs.get('b')!.words).toStrictEqual(new Map([[wordOf('genres', 'ROCK'), 1]]));
        expect(words.get(wordOf('moods', 'Triste'))).toBeGreaterThan(words.get(wordOf('genres', 'Rock'))!);
        expect(map.songs.get('d')!.words.size).toBe(0);
    });

    it('should suppose the genres of a song by what its artist does, only when nobody wrote them', () => {
        const facts = [song('a', 'Ana', 'Rock'), song('b', 'Ana'), song('c', 'Eva', 'Jazz')];
        const { songs } = buildMap(facts, [], new Map([['Ana', ['jazz']]]));

        expect([...songs.get('a')!.words.keys()]).toStrictEqual(['genres:rock']);
        expect([...songs.get('b')!.words.keys()]).toStrictEqual(['genres:jazz']);
    });

    it('should not say what only one person listens to', () => {
        const facts = [song('a', 'Ana', undefined, { people: 1 }), song('b', 'Ana', undefined, { people: 5 })];
        const { songs } = buildMap(facts, []);

        expect([songs.get('a')!.fame, songs.get('b')!.fame]).toStrictEqual([0, 1]);
    });

    it('should tie artists for many reasons, and only the ones that can be listened to', () => {
        const facts = [song('a', 'Ana'), song('b', 'Eva'), song('c', 'Ana', undefined, { artists: ['Ana', 'Leo'] })];
        const { near } = buildMap(facts, [tie('Ana', 'Eva', 'outside', 0.5), tie('Eva', 'Ana', 'group'), tie('Ana', 'Nadie')]);

        expect([...near.get('Ana')!.keys()]).toStrictEqual(['Eva', 'Leo']);
        expect(near.get('Ana')!.get('Eva')).toBeCloseTo(1 - 0.6 * 0.2);
        expect(near.get('Eva')!.get('Ana')).toBe(near.get('Ana')!.get('Eva'));
        expect(near.has('Nadie')).toBe(false);
    });
});

describe('What somebody likes', () => {
    it('should be in groups, each one with the artists of the same kind', () => {
        const map = buildMap(
            [...by('Rap1', 'Rap'), ...by('Rap2', 'Rap'), ...by('Cante', 'Flamenco'), ...by('Otro', undefined)],
            [tie('Cante', 'Otro')],
        );
        const taste = tasteOf(map, [heard('Rap1-00', 9), heard('Rap2-00', 5), heard('Cante-00', 7), heard('Otro-01'), heard('no')]);

        expect(taste.artists.get('Rap1')).toBe(1);
        expect(groupArtists(map, taste).map((group) => [...group.keys()])).toStrictEqual([
            ['Rap1', 'Rap2'],
            ['Cante', 'Otro'],
        ]);
    });

    it('should always have the same chance for the same text', () => {
        const many = Array.from({ length: 1000 }, (_, index) => chance(`song ${index}`));

        expect(chance('one')).toBe(chance('one'));
        expect(many.every((one) => one >= 0 && one < 1)).toBe(true);
        expect(many.reduce((sum, one) => sum + one, 0) / many.length).toBeCloseTo(0.5, 1);
    });
});

describe('Picking songs', () => {
    const facts = [...by('A', 'x', 90), ...by('B', 'x', 90), ...by('C', 'y', 90), ...by('D', 'y', 90)];
    const { songs } = buildMap(facts, []);
    const candidates = [...songs.values()].map(
        (one): ICandidate => ({
            ...{ song: one, group: one.genres[0] === 'x' ? 0 : 1 },
            // The second taste is always worth less
            score: (one.genres[0] === 'x' ? 0.8 : 0.6) + chance(one.id) / 10,
        }),
    );

    it('should not take too many of an artist or of a record', () => {
        const picked = pickSongs(candidates, { count: 30, perArtist: 4, perAlbum: 1 });
        const albums = picked.map(({ song: { album } }) => album);

        expect(picked).toHaveLength(16);
        expect(new Set(albums).size).toBe(16);
        expect(picked[0].score).toBe(Math.max(...candidates.map(({ score }) => score)));
    });

    it('should leave a place for each taste', () => {
        const rules = { count: 20, perArtist: 90, perAlbum: 90 };
        const inFirst = (picked: ICandidate[]) => picked.filter(({ group }) => group === 0).length;

        expect(inFirst(pickSongs(candidates, rules))).toBe(20);
        expect(inFirst(pickSongs(candidates, { ...rules, shares: [0.7, 0.3] }))).toBeGreaterThanOrEqual(13);
        expect(inFirst(pickSongs(candidates, { ...rules, shares: [0.7, 0.3] }))).toBeLessThanOrEqual(17);
    });
});

describe('What is proposed', () => {
    const rap = Array.from({ length: 10 }, (_, index) => `Rap${index}`);
    const cante = Array.from({ length: 10 }, (_, index) => `Cante${index}`);
    const pop = Array.from({ length: 30 }, (_, index) => `Pop${index}`);
    const map = buildMap(
        [
            ...rap.flatMap((one) => by(one, 'Rap')),
            ...cante.flatMap((one) => by(one, 'Flamenco')),
            ...pop.flatMap((one) => by(one, 'Pop')),
        ],
        [...rap.slice(1).map((one) => tie('Rap0', one)), ...cante.slice(1).map((one) => tie('Cante0', one))],
    );
    const listened = [
        ...Array.from({ length: 15 }, (_, index) => heard(`Rap0-${String(index).padStart(2, '0')}`, 6)),
        ...Array.from({ length: 12 }, (_, index) => heard(`Cante0-${String(index).padStart(2, '0')}`, 3)),
    ];
    const { lists, albums, because, ...rest } = suggest(map, listened, 'monday ada');

    it('should have something to discover of each thing that is liked, and a mix for each one', () => {
        const [discover, first, second] = lists;
        const known = new Set(listened.map(({ id }) => id));

        expect(lists.map(({ id }) => id)).toStrictEqual(['discover', 'mix1', 'mix2']);
        expect(discover.songs).toHaveLength(30);
        expect(discover.songs.some((id) => known.has(id))).toBe(false);
        expect(countOf(discover.songs, rap)).toBeGreaterThanOrEqual(10);
        expect(countOf(discover.songs, cante)).toBeGreaterThanOrEqual(8);

        expect(first).toMatchObject({ artists: ['Rap0'], songs: { length: 30 } });
        expect(countOf(first.songs, rap)).toBe(30);
        // Something known, and something else
        expect(known.has(first.songs[0])).toBe(true);
        expect(known.has(first.songs[1])).toBe(false);
        expect(countOf(second.songs, cante)).toBe(30);
        expect(new Set(lists.flatMap(({ songs }) => songs)).size).toBe(lists.flatMap(({ songs }) => songs).length);
    });

    it('should propose records that are not known, and say why each artist', () => {
        expect(albums).toHaveLength(20);
        expect(countOf(albums.map((id) => id.replace(' ', '-')), pop)).toBe(0);
        // 15 of its 20 songs
        expect(albums).not.toContain('Rap0 0');
        expect(because.map(({ artist }) => artist)).toStrictEqual(['Rap0', 'Cante0']);
        expect(because[0].artists).toHaveLength(9);
        expect(rest).toMatchObject({ artists: ['Rap0', 'Cante0'], heard: 27, songs: 1000 });
        expect(rest.genres.map(({ word }) => word)).toStrictEqual(['Rap', 'Flamenco']);
        expect(rest.genres[0].part + rest.genres[1].part).toBeCloseTo(1);
    });

    it('should be the same the whole day, and another one the next day', () => {
        const songsOf = (seed: string) => suggest(map, listened, seed).lists[0].songs;

        expect(songsOf('monday ada')).toStrictEqual(lists[0].songs);
        expect(songsOf('tuesday ada')).not.toStrictEqual(lists[0].songs);
    });

    it('should have something for who has not listened to anything', () => {
        const nothing = suggest(map, [], 'monday bob');

        expect(nothing.lists.map(({ id }) => id)).toStrictEqual(['discover']);
        expect(nothing).toMatchObject({ because: [], heard: 0, albums: { length: 20 } });
        expect(suggest(buildMap([], []), [], 'monday bob')).toMatchObject({ lists: [], albums: [], songs: 0 });
    });

    it('should go on after a song with others like it', () => {
        const others = similarTo(map, map.songs.get('Cante0-00')!).map(({ id }) => id);

        expect(others).toHaveLength(50);
        expect(others).not.toContain('Cante0-00');
        expect(countOf(others.slice(0, 20), cante)).toBe(20);
    });
});
