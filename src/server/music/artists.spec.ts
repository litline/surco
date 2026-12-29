import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';

describe('Artists', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const names = (artists: { name: string }[]) => artists.map(({ name }) => name);
    const titles = (songs: { title: string }[]) => songs.map(({ title }) => title);
    const idOf = async (name: string) =>
        (await database.query<{ id: string }>('select id from artists where name = $1', [name]))[0].id;
    /** A record that listeners see */
    const publish = async (title: string, artist: string, songs: string[], changes = {}) => {
        const { id, ids } = await surco.record(songs, { title, artist, ...changes });
        await surco.albums.setState(ADA, id, 'published');

        return ids;
    };
    const hear = (user: string, files: string[], times = 1, ago = 0) =>
        database.query(
            `insert into plays (user_id, file_id, day, times)
             select $1, file, current_date - $4::int, $3 from unnest($2::uuid[]) as file`,
            [user, files, times, ago],
        );

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
    });

    it('should give them by parts, in the same order as all of them', async () => {
        for (const name of ['Dora', 'Álex', 'Carla', 'Berta']) {
            await publish(`De ${name}`, name, ['Una']);
        }

        await surco.record(['Nada'], { title: 'Borrador', artist: 'Bruno' });

        const all = await surco.artists.all();
        expect(names(all)).toStrictEqual(['Álex', 'Berta', 'Carla', 'Dora']);
        await expect(surco.artists.page({ limit: 2 })).resolves.toStrictEqual(all.slice(0, 2));
        // Who only has a draft does not take the place of anybody
        await expect(surco.artists.page({ limit: 2, after: all[0].id })).resolves.toStrictEqual(all.slice(1, 3));
        await expect(surco.artists.page({ limit: 2, after: all[3].id })).resolves.toStrictEqual([]);
        await expect(surco.artists.page({ after: all[2].id })).resolves.toStrictEqual(all.slice(3));
        await expect(surco.artists.like(['%a%'], 2)).resolves.toStrictEqual(all.slice(0, 2));
        expect(names(await surco.artists.some([all[2].id, await idOf('Bruno'), all[0].id]))).toStrictEqual(['Carla', 'Álex']);
    });

    it('should begin with what is listened to and what is new, without saying what only one person does', async () => {
        const songs: Record<string, string[]> = {};

        for (const name of ['A', 'B', 'C', 'D', 'E', 'F']) {
            songs[name] = await publish(`De ${name}`, name, ['Una', 'Dos']);
        }

        await hear(ADA, songs['F'], 50);
        await hear(ADA, songs['A']);
        const alone = await surco.artists.highlights(ADA);
        expect(names(alone.yours)).toStrictEqual(['F', 'A']);
        expect(alone.popular).toStrictEqual([]);
        expect(alone.rising).toStrictEqual([]);
        expect(names(alone.fresh)).toHaveLength(6);
        await expect(surco.artists.highlights(BOB)).resolves.toMatchObject({ yours: [] });

        // Four that two people know say nothing yet
        for (const [index, name] of ['B', 'C', 'D'].entries()) {
            await hear(ADA, songs[name], 10 - index);
            await hear(BOB, songs[name]);
        }

        await hear(BOB, songs['A'], 20);
        await expect(surco.artists.highlights(BOB)).resolves.toMatchObject({ popular: [], rising: [] });

        await hear(ADA, songs['E'], 2, 10);
        await hear(BOB, songs['E'], 2, 10);
        const { popular, rising } = await surco.artists.highlights(BOB);
        // F has more plays than anybody, and all of them are of Ada
        expect(names(popular)).toStrictEqual(['A', 'B', 'C', 'D', 'E']);
        // E is not of this week, so they are only four
        expect(rising).toStrictEqual([]);

        await hear(BOB, songs['F']);
        const more = await surco.artists.highlights(BOB);
        expect(names(more.popular)[0]).toBe('F');
        expect(names(more.rising).sort()).toStrictEqual(['A', 'B', 'C', 'D', 'F']);
    });

    it('should begin each one with what people listen to, or with some of each record', async () => {
        const old = await publish('Viejo', 'Ana', ['V1', 'V2', 'V3', 'V4'], { released: '1990' });
        const last = await publish('Nuevo', 'Ana', ['N1', 'N2', 'N3'], { released: '2020' });
        await publish('Ajeno', 'Berta', ['Prestada'], { released: '2025' });
        const ana = await idOf('Ana');
        // It plays in the last one that came out, which is not its own
        await database.query(`update tracks set artists = artists || $1::uuid where title = 'Prestada'`, [ana]);

        await hear(ADA, old, 9);
        const before = await surco.artists.one(ana);
        expect(before.top.popular).toBe(false);
        expect(titles(before.top.songs)).toStrictEqual(['N1', 'V1', 'N2', 'V2', 'N3', 'V3', 'V4', 'Prestada']);
        expect(before.top.songs[0]).toMatchObject({ album: { title: 'Nuevo' }, artists: [{ name: 'Ana' }] });
        expect(before).not.toHaveProperty('listeners');

        await hear(BOB, old);
        await hear(BOB, last.slice(0, 1), 3);
        await hear(ADA, last.slice(0, 1));
        await hear(ADA, last.slice(1, 2), 40);
        const after = await surco.artists.one(ana);
        // N2 is only of Ada
        expect(after.top.popular).toBe(true);
        expect(titles(after.top.songs).sort()).toStrictEqual(['N1', 'V1', 'V2', 'V3', 'V4']);
        expect(titles(after.top.songs).at(-1)).toBe('N1');
        expect(after.listeners).toBe(2);
    });

    it('should not wait for five songs when the artist has fewer', async () => {
        const songs = await publish('Corto', 'Ana', ['Una', 'Dos']);
        await hear(ADA, songs);
        await hear(BOB, songs.slice(1), 1);
        await expect(surco.artists.one(await idOf('Ana'))).resolves.toMatchObject({ top: { popular: false } });
        await hear(BOB, songs.slice(0, 1), 5);
        await expect(surco.artists.one(await idOf('Ana'))).resolves.toMatchObject({
            top: { popular: true, songs: [{ title: 'Una' }, { title: 'Dos' }] },
        });
    });

    it('should say who goes with it, except who is already on its page', async () => {
        for (const name of ['Ana', 'Berta', 'Carla', 'Los de Ana']) {
            const songs = await publish(`De ${name}`, name, ['Una']);
            await hear(ADA, songs);
            await hear(BOB, songs);
        }

        const [ana, group] = await Promise.all(['Ana', 'Los de Ana'].map(idOf));
        await database.query('insert into memberships (group_id, member_id) values ($1, $2)', [group, ana]);
        const found = await surco.artists.one(ana);

        expect(names(found.groups)).toStrictEqual(['Los de Ana']);
        expect(names(found.similar).sort()).toStrictEqual(['Berta', 'Carla']);
    });
});
