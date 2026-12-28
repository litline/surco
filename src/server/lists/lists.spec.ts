import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { ListsController } from './controllers/lists.controller';

describe('What each person has', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const titles = ({ songs }: { songs: { title: string }[] }) => songs.map(({ title }) => title);
    const publish = async (songs: string[], changes = {}) => {
        const { id, ids } = await surco.record(songs, changes);
        await surco.albums.setState(ADA, id, 'published');

        return ids;
    };
    const missing = expect.objectContaining({ status: 404 });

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
    });

    it('should have favourites, the last ones first, only for each one', async () => {
        const [one, two] = await publish(['Uno', 'Dos']);
        const { ids: draft } = await surco.record(['Secreta'], { title: 'Borrador' });

        await surco.lists.setFavorite(BOB, one, true);
        await surco.lists.setFavorite(BOB, two, true);
        await surco.lists.setFavorite(BOB, two, true);
        await expect(surco.lists.setFavorite(BOB, draft[0], true)).rejects.toStrictEqual(missing);
        await expect(surco.lists.mine(BOB)).resolves.toStrictEqual({ favorites: [two, one], lists: [] });
        expect(titles(await surco.lists.favorites(BOB))).toStrictEqual(['Dos', 'Uno']);
        await expect(surco.lists.mine(ADA)).resolves.toStrictEqual({ favorites: [], lists: [] });

        // It is not lost while it can not be listened to
        await surco.albums.withdrawTrack(ADA, two, true);
        await expect(surco.lists.mine(BOB)).resolves.toMatchObject({ favorites: [one] });
        await surco.albums.withdrawTrack(ADA, two, false);
        await surco.lists.setFavorite(BOB, one, false);
        await expect(surco.lists.mine(BOB)).resolves.toMatchObject({ favorites: [two] });
    });

    it('should keep songs in the order of who chose them, once each one', async () => {
        const [one, two, three] = await publish(['Uno', 'Dos', 'Tres']);
        const { id } = await surco.lists.create(BOB, { name: '  Para   correr ' });

        await expect(surco.lists.add(BOB, id, [three, one, three])).resolves.toStrictEqual({ added: 2 });
        await expect(surco.lists.add(BOB, id, [one, two])).resolves.toStrictEqual({ added: 1 });
        await expect(surco.lists.one(BOB, id)).resolves.toMatchObject({ name: 'Para correr', tracks: 3, more: false });
        expect(titles(await surco.lists.one(BOB, id))).toStrictEqual(['Tres', 'Uno', 'Dos']);

        await surco.lists.sort(BOB, id, [two, three]);
        expect(titles(await surco.lists.one(BOB, id))).toStrictEqual(['Dos', 'Tres', 'Uno']);
        await surco.lists.remove(BOB, id, three);
        await surco.lists.add(BOB, id, [three]);
        expect(titles(await surco.lists.one(BOB, id))).toStrictEqual(['Dos', 'Uno', 'Tres']);

        await surco.albums.withdrawTrack(ADA, one, true);
        await expect(surco.lists.mine(BOB)).resolves.toMatchObject({ lists: [{ id, tracks: 2 }] });
        await expect(surco.lists.update(BOB, id, { filter: { genres: ['Pop'] } })).rejects.toMatchObject({
            code: 'LIST_OF_SONGS',
        });
        await expect(surco.lists.update(BOB, id, { name: 'Otra' })).resolves.toMatchObject({ name: 'Otra', tracks: 2 });
    });

    it('should not show a list to anybody else, nor change the catalogue', async () => {
        const [one] = await publish(['Uno']);
        const before = await surco.catalog.all();
        const written = surco.vitral.requests.filter(({ method }) => method !== 'GET').length;
        const { id } = await surco.lists.create(BOB, { name: 'Mía' });
        await surco.lists.add(BOB, id, [one]);

        await expect(surco.lists.mine(ADA)).resolves.toMatchObject({ lists: [] });
        await expect(surco.lists.one(ADA, id)).rejects.toStrictEqual(missing);
        await expect(surco.lists.update(ADA, id, { name: 'Suya' })).rejects.toStrictEqual(missing);
        await expect(surco.lists.add(ADA, id, [one])).rejects.toStrictEqual(missing);
        await expect(surco.lists.sort(ADA, id, [one])).rejects.toStrictEqual(missing);
        await expect(surco.lists.remove(ADA, id, one)).rejects.toStrictEqual(missing);
        await expect(surco.lists.delete(ADA, id)).rejects.toStrictEqual(missing);
        await surco.lists.delete(BOB, id);
        await expect(surco.lists.one(BOB, id)).rejects.toStrictEqual(missing);

        await expect(surco.catalog.all()).resolves.toStrictEqual(before);
        expect(surco.vitral.requests.filter(({ method }) => method !== 'GET')).toHaveLength(written);
    });

    it('should fill a smart list by itself', async () => {
        await publish(['Uno'], { title: 'A', type: 'ep' });
        const { id } = await surco.lists.create(BOB, { name: 'EPs', filter: { types: ['ep'] }, order: 'title' });
        expect(titles(await surco.lists.one(BOB, id))).toStrictEqual(['Uno']);

        const [album] = await publish(['Dos'], { title: 'B', type: 'album' });
        await publish(['Cero'], { title: 'C', type: 'ep' });
        expect(titles(await surco.lists.one(BOB, id))).toStrictEqual(['Cero', 'Uno']);
        await expect(surco.lists.add(BOB, id, [album])).rejects.toMatchObject({ code: 'SMART_LIST' });

        await surco.lists.update(BOB, id, { filter: { types: ['album'] } });
        await expect(surco.lists.one(BOB, id)).resolves.toMatchObject({ filter: { types: ['album'] }, order: 'title' });
        expect(titles(await surco.lists.one(BOB, id))).toStrictEqual(['Dos']);
    });

    it('should stop at what a screen can show', async () => {
        const [one] = await publish(['Uno']);
        const { id } = await surco.lists.create(BOB, { name: 'Llena' });
        await database.query(
            `with more as (insert into files (id, kind, name, size)
                select gen_random_uuid(), 'audio', 'x', 1 from generate_series(1, 1000) returning id)
             insert into playlist_tracks select $1, id, 1 from more`,
            [id],
        );
        await expect(surco.lists.add(BOB, id, [one])).rejects.toMatchObject({ code: 'LIST_FULL' });
        await expect(surco.lists.one(BOB, id)).resolves.toMatchObject({ songs: [] });

        await database.query(
            `insert into playlists (id, user_id, name) select gen_random_uuid(), $1, 'x' from generate_series(1, 499)`,
            [BOB],
        );
        await expect(surco.lists.create(BOB, { name: 'Otra' })).rejects.toMatchObject({ code: 'TOO_MANY_LISTS' });
    });

    it('should be asked for through the API', async () => {
        const [one, two] = await publish(['Uno', 'Dos']);
        const { call } = await serve(new ListsController(getGuard(['catalog:manage', 'members']), surco.lists, surco.habits));

        await expect(call('PUT', `/mine/favorites/${one}`)).resolves.toMatchObject({ status: 204 });
        await expect(call('GET', '/mine/favorites')).resolves.toMatchObject({ body: { songs: [{ id: one }] } });
        await expect(call('DELETE', `/mine/favorites/${one}`)).resolves.toMatchObject({ status: 204 });
        await expect(call('PUT', '/mine/favorites/no')).resolves.toMatchObject({ status: 400 });

        await surco.listen.play(ADA, one);
        await surco.listen.play(ADA, one);
        await expect(call('GET', '/mine/habits/repeat')).resolves.toMatchObject({ status: 200 });
        await expect(call('GET', '/mine/habits/others')).resolves.toMatchObject({ status: 400 });

        const { status, body } = await call('POST', '/mine/lists', { name: 'Una' });
        expect(status).toBe(201);
        const path = `/mine/lists/${body.id}`;
        await expect(call('POST', `${path}/songs`, { ids: [one, two] })).resolves.toMatchObject({ body: { added: 2 } });
        await expect(call('PUT', `${path}/songs`, { ids: [two, one] })).resolves.toMatchObject({ status: 204 });
        await expect(call('DELETE', `${path}/songs/${one}`)).resolves.toMatchObject({ status: 204 });
        await expect(call('DELETE', `${path}/songs/no`)).resolves.toMatchObject({ status: 400 });
        await expect(call('GET', path)).resolves.toMatchObject({ body: { songs: [{ id: two }] } });
        await expect(call('PATCH', path, { name: 'Dos' })).resolves.toMatchObject({ body: { name: 'Dos' } });
        await expect(call('PATCH', path, {})).resolves.toMatchObject({ status: 400 });
        await expect(call('POST', '/mine/lists', { name: 'X', filter: { owner: 'me' } })).resolves.toMatchObject({
            status: 400,
        });
        await expect(call('GET', '/mine')).resolves.toMatchObject({ body: { favorites: [], lists: [{ name: 'Dos' }] } });
        await expect(call('DELETE', path)).resolves.toMatchObject({ status: 204 });
        await expect(call('GET', path)).resolves.toMatchObject({ status: 404 });
    });
});
