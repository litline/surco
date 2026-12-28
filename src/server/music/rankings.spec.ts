import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';

const EVE = 'cccccccc-0000-4000-8000-000000000003';

describe('What people listen to', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const titles = ({ songs }: { songs: { title: string }[] }) => songs.map(({ title }) => title);
    const publish = async (songs: string[], changes = {}) => {
        const { id, ids } = await surco.record(songs, changes);
        await surco.albums.setState(ADA, id, 'published');

        return ids;
    };
    const play = (who: string, song: string, daysAgo: number, times = 1) =>
        database.query(
            `insert into plays (user_id, file_id, day, times, last_at)
             values ($1, $2, current_date - $3::int, $4, now() - $3::int * interval '1 day')`,
            [who, song, daysAgo, times],
        );
    const numbered = (count: number) => Array.from({ length: count }, (_, index) => `Canción ${index + 10}`);

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
        await database.query(`insert into users (id, name) values ($1, 'Eve')`, [EVE]);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should put first what is listened to lately, and what more people listen to', async () => {
        const [much, many, old, alone] = await publish(['Mucho', 'Muchos', 'Vieja', 'Sola', 'Nunca']);
        await Promise.all([
            ...[play(ADA, much, 1, 9), play(BOB, much, 29, 1)],
            ...[play(ADA, many, 1), play(BOB, many, 2), play(EVE, many, 3)],
            ...[play(ADA, old, 30, 50), play(BOB, old, 200, 50)],
            // What only one person listens to is not told to the others
            play(ADA, alone, 1, 99),
        ]);

        expect(titles(await surco.songs.songs({}, 'month'))).toStrictEqual(['Mucho', 'Muchos']);
        expect(titles(await surco.songs.songs({}, 'popular'))).toStrictEqual(['Muchos', 'Mucho']);
        // As an order, it has all of them. As a list with an end, only the ones that count
        expect(titles(await surco.songs.songs({}, 'plays'))).toHaveLength(5);
        const id = await surco.views.create(ADA, { name: 'De siempre', filter: {}, order: 'plays', limit: 2 });
        await expect(surco.songs.view(id)).resolves.toMatchObject({
            ...{ tracks: 2, more: false },
            songs: [{ title: 'Vieja' }, { title: 'Mucho' }],
        });
    });

    it('should tell what is on the rise from what is always listened to', async () => {
        const [fresh, always, less] = await publish(['Nueva', 'Siempre', 'Menos']);
        const weeks = [0, 7, 14, 21, 28];
        await Promise.all([
            ...[play(ADA, fresh, 0), play(BOB, fresh, 6)],
            ...weeks.flatMap((day) => [play(ADA, always, day), play(BOB, always, day)]),
            ...[play(ADA, less, 1), ...weeks.slice(1).flatMap((day) => [play(ADA, less, day), play(EVE, less, day)])],
        ]);

        expect(titles(await surco.songs.songs({}, 'rising'))).toStrictEqual(['Nueva']);
        await play(EVE, always, 1);
        expect(titles(await surco.songs.songs({}, 'rising'))).toStrictEqual(['Nueva', 'Siempre']);
    });

    it('should put first the favourites of more people', async () => {
        const [two, three, one] = await publish(['Dos', 'Tres', 'Una']);
        await Promise.all([
            ...[ADA, BOB].map((who) => surco.lists.setFavorite(who, two, true)),
            ...[ADA, BOB, EVE].map((who) => surco.lists.setFavorite(who, three, true)),
            surco.lists.setFavorite(EVE, one, true),
        ]);

        expect(titles(await surco.songs.songs({}, 'favorites'))).toStrictEqual(['Tres', 'Dos']);
        await surco.albums.withdrawTrack(ADA, three, true);
        expect(titles(await surco.songs.songs({}, 'favorites'))).toStrictEqual(['Dos']);
    });

    it('should stop a view where it says, and count what it shows', async () => {
        const pop = await publish(numbered(12), { title: 'Pop' });
        const rock = await publish(['Rock'], { title: 'Rock', type: 'ep' });
        const ranking = { order: 'month', limit: 11 } as const;
        const all = await surco.views.create(ADA, { name: 'Más escuchadas', filter: {}, ...ranking });
        const albums = await surco.views.create(ADA, { name: 'De discos', filter: { types: ['album'] }, ...ranking });
        const few = await surco.views.create(ADA, { name: 'De EPs', filter: { types: ['ep'] }, ...ranking });
        const three = await surco.views.create(ADA, { name: 'Tres', filter: {}, order: 'title', limit: 3 });

        // Nobody has listened to anything yet
        const seen = async () => (await surco.music.home(BOB)).views.map(({ id, tracks }) => [id, tracks]);
        await expect(seen()).resolves.toStrictEqual([[three, 3]]);

        await Promise.all([...rock, ...pop].flatMap((song) => [play(ADA, song, 1), play(BOB, song, 2)]));
        await expect(seen()).resolves.toStrictEqual([
            [all, 11],
            [albums, 11],
            [three, 3],
        ]);
        // Its curator sees why it is not there
        await expect(surco.views.one(few)).resolves.toMatchObject({ tracks: 1, limit: 11 });
        expect(titles(await surco.songs.view(few))).toStrictEqual(['Rock']);
        expect(titles(await surco.songs.view(albums))).not.toContain('Rock');
        const { songs, ...view } = await surco.songs.view(three);
        expect(titles({ songs })).toStrictEqual(['Canción 10', 'Canción 11', 'Canción 12']);
        expect(view).toStrictEqual({ id: three, name: 'Tres', tracks: 3, more: false });

        await surco.views.update(ADA, three, { name: 'Todas' });
        await expect(surco.views.one(three)).resolves.toMatchObject({ limit: 3 });
        await surco.views.update(ADA, three, { limit: 0 });
        expect(await surco.views.one(three)).not.toHaveProperty('limit');
        await expect(surco.songs.view(three)).resolves.toMatchObject({ tracks: 13 });
    });

    it('should look at every song to know which ones are first', async () => {
        // More than what is read of a search
        const ids = await publish(numbered(12));
        await Promise.all(ids.flatMap((song, index) => [play(ADA, song, 1, index + 1), play(BOB, song, 1)]));

        await expect(surco.songs.songs({}, 'month')).resolves.toMatchObject({ songs: { length: 12, 0: { id: ids[11] } } });
        await expect(surco.songs.songs({ types: ['album'] }, 'month')).resolves.toMatchObject({
            songs: { length: 12, 0: { id: ids[11] } },
        });
        await expect(surco.songs.songs({ types: ['ep'] }, 'month')).resolves.toMatchObject({ songs: [] });
    });

    it('should make lists of what each person listens to', async () => {
        const ids = await publish(numbered(12));
        const [first, ...rest] = ids.slice(0, 5);
        await Promise.all([
            play(ADA, first, 1, 9),
            ...rest.map((song) => play(ADA, song, 29, 2)),
            // Only once, and too long ago
            play(ADA, ids[5], 1),
            play(ADA, ids[6], 30, 9),
            // It was listened to a lot, and not anymore
            play(ADA, ids[7], 61, 3),
            play(ADA, ids[7], 90, 3),
            play(ADA, ids[8], 60, 9),
            play(ADA, ids[9], 90, 3),
        ]);

        const repeat = await surco.habits.one(ADA, 'repeat');
        expect(repeat).toMatchObject({ songs: { length: 5, 0: { title: 'Canción 10' } }, more: false });
        expect(titles(await surco.habits.one(ADA, 'forgotten'))).toStrictEqual(['Canción 17']);
        await expect(surco.music.home(ADA)).resolves.toMatchObject({ habits: [{ id: 'repeat', tracks: 5 }] });
        // They are of nobody else
        await expect(surco.music.home(BOB)).resolves.toMatchObject({ habits: [] });
        await expect(surco.habits.one(BOB, 'repeat')).resolves.toStrictEqual({ songs: [], more: false });

        // It comes back
        await play(ADA, ids[7], 0);
        expect(titles(await surco.habits.one(ADA, 'forgotten'))).toStrictEqual([]);
    });
});
