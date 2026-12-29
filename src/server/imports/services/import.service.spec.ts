import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { ImportsController } from '../controllers/imports.controller';

import { ImportService } from './import.service';

const LIST = 'https://www.youtube.com/playlist?list=PLabcdefghijk';
const video = (letter: string) => `https://www.youtube.com/watch?v=${letter.repeat(11)}`;
/** The start of a WebP */
const COVER = Buffer.from('RIFF0000WEBPVP8 ').toString('base64');

describe('Links to bring', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;
    let imports: ImportService;
    const silence = (minutes: number) =>
        database.query(`update imports set seen_at = now() - make_interval(mins => $1) where state = 'working'`, [minutes]);

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
        await database.query('delete from settings');
        imports = new ImportService(database, surco.albums);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should wait in order, each one once', async () => {
        await expect(imports.all()).resolves.toStrictEqual({ imports: [] });
        await expect(imports.add(ADA, [video('a'), `${LIST}&index=2`, 'youtu.be/aaaaaaaaaaa'])).resolves.toBe(2);
        await expect(imports.add(ADA, ['https://example.com'])).rejects.toMatchObject({ status: 400, code: 'NOT_YOUTUBE' });

        const { imports: all, workerAt } = await imports.all();
        expect(all).toMatchObject([
            { url: video('a'), kind: 'video', state: 'waiting', by: 'Ada', albums: [] },
            { url: LIST, kind: 'list', state: 'waiting' },
        ]);
        expect(workerAt).toBeUndefined();

        await expect(imports.next()).resolves.toMatchObject({ url: video('a'), state: 'working' });
        await expect(imports.next()).resolves.toMatchObject({ url: LIST });
        await expect(imports.next()).resolves.toBeUndefined();
        await expect(imports.all()).resolves.toHaveProperty('workerAt');
    });

    it('should say how it goes, and what came out of it', async () => {
        await imports.add(ADA, [video('a')]);
        const { id } = (await imports.next())!;
        const { id: album } = await surco.record(['One']);

        await imports.update(ADA, id, { title: 'El patio', done: 1, total: 2 });
        await imports.update(ADA, id, {});
        await imports.update(ADA, id, { album: { id: album, small: COVER, large: COVER } });
        const { cover_id: cover } = (await database.query<{ cover_id: string }>('select cover_id from albums'))[0];
        expect(cover).toBeTruthy();
        // Somebody may have changed it
        await imports.update(ADA, id, { album: { id: album, small: COVER, large: COVER }, state: 'done' });
        await expect(database.query('select cover_id from albums')).resolves.toStrictEqual([{ cover_id: cover }]);
        expect((await imports.all()).imports).toMatchObject([
            { state: 'done', title: 'El patio', done: 1, total: 2, albums: [{ id: album, title: 'El patio', state: 'draft' }] },
        ]);
        // It is over
        await expect(imports.update(ADA, id, {})).rejects.toMatchObject({ status: 404 });
    });

    it('should only touch the drafts of who makes them', async () => {
        await imports.add(ADA, [video('a')]);
        const { id } = (await imports.next())!;
        const { id: album } = await surco.record(['One']);

        await expect(imports.update(BOB, id, { album: { id: album } })).rejects.toMatchObject({ status: 404 });
        await surco.albums.setState(ADA, album, 'published');
        await expect(imports.update(ADA, id, { album: { id: album } })).rejects.toMatchObject({ status: 404 });
        expect((await imports.all()).imports[0].albums).toStrictEqual([]);
    });

    it('should be taken again when it was left halfway, but not for ever', async () => {
        await imports.add(ADA, [video('a'), video('b')]);
        const first = (await imports.next())!;
        await silence(9);
        await expect(imports.next()).resolves.toMatchObject({ url: video('b') });
        await imports.delete((await imports.all()).imports.find(({ url }) => url === video('b'))!.id);

        for (let tries = 0; tries < 2; tries++) {
            await silence(11);
            await expect(imports.next()).resolves.toMatchObject({ id: first.id });
        }

        await silence(11);
        await expect(imports.next()).resolves.toBeUndefined();
        expect((await imports.all()).imports).toMatchObject([{ state: 'failed', error: 'UNKNOWN' }]);
        await imports.retry(first.id);
        await expect(imports.retry(first.id)).rejects.toMatchObject({ status: 404 });
        await expect(imports.next()).resolves.toMatchObject({ id: first.id });
        await imports.update(ADA, first.id, { state: 'failed', error: 'BLOCKED' });
        expect((await imports.all()).imports).toMatchObject([{ state: 'failed', error: 'BLOCKED' }]);
    });

    it('should be asked from a screen and from a program', async () => {
        // These are real requests
        vi.unstubAllGlobals();
        const { call } = await serve(new ImportsController(getGuard(), imports));

        await expect(call('POST', '/imports', { urls: [video('a')] })).resolves.toMatchObject({ status: 201, body: { added: 1 } });
        await expect(call('POST', '/imports', { urls: [] })).resolves.toMatchObject({ status: 400 });
        const { body } = await call('POST', '/imports/next');
        expect(body.import).toMatchObject({ url: video('a') });
        const path = `/imports/${body.import.id}`;
        await expect(call('PATCH', path, { state: 'waiting' })).resolves.toMatchObject({ status: 400 });
        await expect(call('PATCH', path, { state: 'failed' })).resolves.toMatchObject({ status: 204 });
        await expect(call('POST', `${path}/retry`)).resolves.toMatchObject({ status: 204 });
        await expect(call('GET', '/imports')).resolves.toMatchObject({ body: { imports: [{ state: 'waiting' }] } });
        await expect(call('DELETE', path)).resolves.toMatchObject({ status: 204 });
        await expect(call('DELETE', path)).resolves.toMatchObject({ status: 404 });
        await expect(call('POST', '/imports/next')).resolves.toMatchObject({ status: 200, body: {} });

        for (const permission of ['catalog:manage', 'uploads:manage'] as const) {
            const closed = await serve(new ImportsController(getGuard([permission]), imports));

            await expect(closed.call('GET', '/imports')).resolves.toMatchObject({ status: 403 });
        }
    });
});
