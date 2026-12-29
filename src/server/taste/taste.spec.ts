import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';
import { getMetrics } from '@mocks/metrics.mock';

import { TasteController } from './controllers/taste.controller';

const DAY = 24 * 60 * 60_000;

describe('What is proposed to each person', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    /** Many records at once, as if somebody had uploaded and published them */
    const publish = async (artists: Record<string, { genre?: string; songs: number; year?: number }>) => {
        const known: Record<string, { id: string; album: string; songs: string[] }> = {};

        for (const [name, { genre, songs, year }] of Object.entries(artists)) {
            const [{ artist, album, ids }] = await database.query<{ artist: string; album: string; ids: string[] }>(
                `with artist as (insert into artists (id, name, key, called) values (gen_random_uuid(), $1, lower($1::text), lower($1::text)) returning id),
                 album as (
                    insert into albums (id, artist_id, title, label, type, state, folder_id, published_at)
                    select gen_random_uuid(), id, $1, $1, 'album', 'published', gen_random_uuid(), now() from artist
                    returning id
                 ), sent as (
                    insert into files (id, name, path, size, kind, arrived_at, user_id)
                    select gen_random_uuid(), $1::text || place, 'Music', 10, 'audio', now(), $5::uuid
                    from generate_series(1, $2::int) as place returning id
                 ), songs as (
                    insert into tracks (file_id, album_id, title, artists, genres, year, published)
                    select sent.id, album.id, $1, array[artist.id], $3::text[], $4::int, true from sent, album, artist
                    returning file_id
                 ) select artist.id as artist, album.id as album, array(select id from sent) as ids from artist, album`,
                [name, songs, genre ? [genre] : [], year ?? null, ADA],
            );

            known[name] = { id: artist, album, songs: ids };
        }

        return known;
    };
    const play = (who: string, songs: string[], times = 3, days = 0) =>
        database.query(
            `insert into plays (user_id, file_id, day, times) select $1, id, current_date - $3::int, $4
             from unnest($2::uuid[]) as id`,
            [who, songs, days, times],
        );
    const artistsOf = ({ songs }: { songs: { artists: { name: string }[] }[] }) =>
        songs.map(({ artists }) => artists[0].name);

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
        // The one of the test is needed to call to our own server
        const fake = globalThis.fetch;
        vi.unstubAllGlobals();
        const real = globalThis.fetch;
        vi.stubGlobal('fetch', (input: Request | string, init?: RequestInit) =>
            (typeof input === 'string' ? input : input.url).startsWith('http://vitral') ? fake(input, init) : real(input, init),
        );
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    const some = (prefix: string, genre: string, many: number) =>
        Object.fromEntries(Array.from({ length: many }, (_, index) => [`${prefix}${index}`, { genre, songs: 12 }]));

    it('should mix what is known with what goes with it, and with nothing else', async () => {
        const music = await publish({ ...some('Rap', 'Rap', 6), ...some('Cante', 'Flamenco', 6), ...some('Pop', 'Pop', 6) });
        await play(ADA, music['Rap0'].songs.slice(0, 8));

        const summary = await surco.habits.suggested(ADA);
        expect(summary).toMatchObject([
            { id: 'discover' },
            { id: 'mix1', about: ['Rap0'] },
        ]);

        const discover = await surco.habits.one(ADA, 'discover');
        expect(discover.songs).toHaveLength(summary[0].tracks);
        expect(artistsOf(discover).filter((name) => name.startsWith('Rap')).length).toBeGreaterThanOrEqual(10);
        expect(discover.songs.map(({ id }) => id).filter((id) => music['Rap0'].songs.slice(0, 8).includes(id))).toHaveLength(0);

        // What has nothing to do with it only arrives by chance: nobody has said yet that the others are like it
        await expect(surco.habits.one(ADA, 'mix4')).resolves.toStrictEqual({ songs: [], more: false });
        await expect(surco.music.home(ADA)).resolves.toMatchObject({
            habits: [{ id: 'repeat' }, { id: 'discover' }, { id: 'mix1' }],
        });
    });

    it('should know who is like who by what is said outside, and by what people listen to', async () => {
        const music = await publish(some('Uno', 'Rock', 8));
        const [first, second, third, fourth] = Object.values(music);
        const mbid = 'cccccccc-0000-4000-8000-000000000001';

        await database.query('insert into artist_links (artist_id, mbid, genres) values ($1, $2, $3), ($4, $5, $3)', [
            ...[first.id, mbid.replace('1', '2'), ['folk'], second.id, mbid],
        ]);
        await database.query(
            `insert into artist_likes (artist_id, mbid, key, score)
             values ($1, $2, 'otro nombre', 100), ($1, gen_random_uuid(), 'uno2', 25), ($1, gen_random_uuid(), 'nadie', 90)`,
            [first.id, mbid],
        );
        await play(ADA, [first.songs[0], fourth.songs[0]]);

        // Only one person: it would say what that person listens to
        const { near } = await surco.taste.map();
        expect([...near.get(first.id)!]).toStrictEqual([
            [second.id, 0.8],
            [third.id, 0.4],
        ]);

        await play(BOB, [first.songs[1], fourth.songs[2]]);
        const again = await getSurcoWithSame();
        expect((await again.map()).near.get(first.id)!.get(fourth.id)).toBeCloseTo(0.8 * (2 / 5));
    });

    /** Another server with the same database */
    const getSurcoWithSame = async () => {
        const { TasteService } = await import('./services/taste.service');

        return new TasteService(database, getMetrics());
    };

    it('should have a screen to find something new', async () => {
        const music = await publish({
            ...some('Rap', 'Rap', 5),
            ...some('Pop', 'Pop', 6),
            Viejo: { genre: 'Copla', songs: 3, year: 1956 },
        });
        await play(ADA, music['Viejo'].songs);
        vi.spyOn(surco.music, 'albums').mockResolvedValue(
            Object.entries(music).map(([title, { id, album }]) => ({
                ...{ id: album, title, artist: { id, name: title }, type: 'album', tracks: 12 },
                publishedAt: '2026-12-01T10:00:00.000Z',
            })),
        );
        const { call } = await serve(new TasteController(getGuard([]), surco.explore));

        const { status, body } = await call('GET', '/explore');
        expect(status).toBe(200);
        expect(body).toMatchObject({
            lists: [{ id: 'discover' }],
            because: [],
            ways: {
                genres: [
                    { word: 'Copla', tracks: 3 },
                    { word: 'Pop', tracks: 72 },
                    { word: 'Rap', tracks: 60 },
                ],
                moods: [],
                decades: [{ word: 1950, tracks: 3 }],
            },
            taste: { artists: [{ name: 'Viejo' }], genres: [{ word: 'Copla', part: 1 }], heard: 3, songs: 135 },
        });
        expect(body.albums).toHaveLength(11);

        // Who has not listened to anything has no taste yet
        const { taste, ...bob } = await surco.explore.explore(BOB);
        expect(taste).toBeUndefined();
        expect(bob.lists).toMatchObject([{ id: 'discover' }]);

        const similar = await call('GET', `/songs/${music['Rap0'].songs[0]}/similar`);
        expect(similar.status).toBe(200);
        expect(artistsOf(similar.body).slice(0, 4)).toStrictEqual(['Rap0', 'Rap0', 'Rap1', 'Rap1'].map(() => expect.stringMatching(/^Rap/)));
        await expect(call('GET', `/songs/${ADA}/similar`)).resolves.toMatchObject({ status: 404 });
        await expect(call('GET', '/songs/no/similar')).resolves.toMatchObject({ status: 400 });
    });

    it('should not propose what is withdrawn after it was thought', async () => {
        const music = await publish(some('Uno', 'Rock', 8));
        const before = await surco.habits.one(ADA, 'discover');
        await database.query(`update tracks set withdrawn = true where file_id = $1`, [before.songs[0].id]);
        await database.query(`update albums set state = 'withdrawn' where id = $1`, [music['Uno1'].album]);

        const after = await surco.habits.one(ADA, 'discover');
        expect(after.songs.map(({ id }) => id)).not.toContain(before.songs[0].id);
        expect(artistsOf(after)).not.toContain('Uno1');
        expect((await surco.explore.similar(before.songs[1].id)).songs.map(({ id }) => id)).not.toContain(before.songs[0].id);
    });

    it('should remember it the whole day, but less when somebody has just begun', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 1, 10) });
        const music = await publish(some('Uno', 'Rock', 12));
        const { taste } = surco;
        const first = await taste.of(ADA);

        await play(ADA, music['Uno3'].songs);
        await expect(taste.of(ADA)).resolves.toBe(first);

        vi.setSystemTime(Date.now() + 11 * 60_000);
        const second = await taste.of(ADA);
        expect(second.artists).toStrictEqual([music['Uno3'].id]);

        // With enough artists, until tomorrow
        await play(ADA, Object.values(music).slice(4).flatMap(({ songs }) => songs.slice(0, 2)));
        vi.setSystemTime(Date.now() + 11 * 60_000);
        const third = await taste.of(ADA);
        expect(third.artists).toHaveLength(9);
        vi.setSystemTime(Date.now() + 5 * 60 * 60_000);
        await expect(taste.of(ADA)).resolves.toBe(third);
        vi.setSystemTime(Date.now() + DAY);
        await expect(taste.of(ADA)).resolves.not.toBe(third);
    });

    it('should go on with what it knew when the database fails, and try again when it knew nothing', async () => {
        vi.useFakeTimers({ toFake: ['Date'], now: new Date(2026, 11, 1, 10) });
        await publish(some('Uno', 'Rock', 2));
        const { taste } = surco;
        const query = vi.spyOn(database, 'query').mockRejectedValue(new Error('It is not there'));

        await expect(taste.map()).rejects.toThrow('It is not there');
        await expect(taste.of(ADA)).rejects.toThrow('It is not there');
        query.mockRestore();
        const map = await taste.map();
        expect(map.songs.size).toBe(24);
        await expect(taste.of(ADA)).resolves.toMatchObject({ songs: 24 });

        vi.setSystemTime(Date.now() + 31 * 60_000);
        const failing = vi.spyOn(database, 'query').mockRejectedValue(new Error('It is not there'));
        await expect(taste.map()).resolves.toBe(map);
        await vi.waitFor(() => expect(failing).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve));
        failing.mockRestore();
        await expect(taste.map()).resolves.toBe(map);

        // Nobody waits for the new one
        vi.setSystemTime(Date.now() + 2 * 60_000);
        await expect(taste.map()).resolves.toBe(map);
        await vi.waitFor(async () => expect(await taste.map()).not.toBe(map));
    });
});
