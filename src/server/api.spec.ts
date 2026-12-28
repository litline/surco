import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { CatalogController } from './catalog/controllers/catalog.controller';
import { AlbumsController } from './music/controllers/albums.controller';
import { CoversController } from './music/controllers/covers.controller';
import { ConnectionsController } from './uploads/controllers/connections.controller';
import { UploadsController } from './uploads/controllers/uploads.controller';

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]).toString('base64');

describe('The API', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    /** Curators see more covers than listeners */
    const start = async (kind: 'catalog' | 'connections' | 'music' | 'uploads', curator = true) => {
        const guard = getGuard(curator ? [] : ['catalog:manage']);
        const access = { permissions: async () => new Set(curator ? (['catalog:manage'] as const) : []) };

        switch (kind) {
            case 'catalog':
                return serve(new CatalogController(guard, surco.catalog, surco.albums, surco.files, surco.check));
            case 'uploads':
                return serve(new UploadsController(guard, surco.uploads));
            case 'connections':
                return serve(new ConnectionsController(guard, surco.vitral.service));
            default: {
                const albums = await serve(new AlbumsController(guard, surco.music));
                const covers = await serve(new CoversController(guard, access as never, surco.music));

                return {
                    url: covers.url,
                    call: (method: string, path: string) =>
                        (path.startsWith('/covers') ? covers : albums).call(method, path),
                };
            }
        }
    };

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

    it('should take a record from its files to the listeners', async () => {
        const uploads = await start('uploads');
        const catalog = await start('catalog');
        const music = await start('music', false);
        const file = { name: 'one.flac', path: 'A/B', size: 3, modifiedAt: '2026-12-01T10:00:00.000Z' };
        const { status, body: upload } = await uploads.call('POST', '/uploads', { ...file, type: 'audio/flac' });

        expect(status).toBe(201);
        await expect(uploads.call('POST', '/uploads/known', { files: [file] })).resolves.toMatchObject({
            body: [{ index: 0, state: 'arriving' }],
        });
        await expect(uploads.call('POST', `/uploads/${upload.id}/complete`)).resolves.toMatchObject({ status: 204 });
        await expect(uploads.call('DELETE', `/uploads/${upload.id}`)).resolves.toMatchObject({ status: 204 });

        const created = await catalog.call('POST', '/catalog/albums', {
            title: 'B',
            artist: 'A',
            type: 'album',
            songs: [surco.song(upload.id, 'One')],
        });
        expect(created).toMatchObject({ status: 201, body: { title: 'B', state: 'draft', songs: [{ title: 'One' }] } });
        const path = `/catalog/albums/${created.body.id}`;

        await expect(music.call('GET', '/albums')).resolves.toMatchObject({ status: 200, body: [] });
        await expect(music.call('GET', `/albums/${created.body.id}`)).resolves.toMatchObject({ status: 404 });
        const covered = await catalog.call('PUT', `${path}/cover`, { small: WEBP, large: WEBP });
        const cover = `/covers/${covered.body.coverId}/small`;
        await expect(music.call('GET', cover)).resolves.toMatchObject({ status: 404 });
        await expect((await start('music')).call('GET', cover)).resolves.toMatchObject({ status: 200 });

        await expect(catalog.call('PUT', `${path}/state`, { state: 'published' })).resolves.toMatchObject({
            body: { state: 'published', pending: false },
        });
        await expect(music.call('GET', '/albums')).resolves.toMatchObject({ body: [{ title: 'B', tracks: 1 }] });
        await expect(music.call('GET', `/albums/${created.body.id}`)).resolves.toMatchObject({ status: 200 });
        const image = await music.call('GET', cover);
        expect(image.headers.get('content-type')).toBe('image/webp');
        expect(image.headers.get('cache-control')).toContain('private');

        await expect(catalog.call('PATCH', path, { license: null, title: 'C' })).resolves.toMatchObject({
            body: { title: 'C' },
        });
        await expect(catalog.call('GET', path)).resolves.toMatchObject({ body: { title: 'C' } });
        await expect(catalog.call('PATCH', `/catalog/tracks/${upload.id}`, { withdrawn: true })).resolves.toMatchObject({
            status: 204,
        });
        await expect(catalog.call('DELETE', `/catalog/files/${upload.id}`)).resolves.toMatchObject({ status: 204 });
        await expect(catalog.call('POST', `/catalog/files/${upload.id}/restore`)).resolves.toMatchObject({ status: 204 });
        await expect(catalog.call('POST', '/catalog/check')).resolves.toMatchObject({ status: 204 });
        await expect(catalog.call('GET', '/catalog')).resolves.toMatchObject({ body: { albums: [{ title: 'C' }] } });
        await expect(catalog.call('GET', '/catalog/vocabulary')).resolves.toMatchObject({ body: { artists: ['A', 'Triana'] } });
    });

    it.each([
        ['POST', '/catalog/albums', { title: '', artist: 'A', type: 'album', songs: [] }],
        ['PATCH', `/catalog/albums/${ADA}`, {}],
        ['PATCH', `/catalog/albums/${ADA}`, { released: 'yesterday' }],
        ['PUT', `/catalog/albums/${ADA}/state`, { state: 'draft' }],
        ['GET', '/catalog/albums/one', undefined],
        ['PUT', `/catalog/albums/${ADA}/cover`, { small: '<svg>', large: '' }],
    ])('should refuse %s %s %j', async (method, path, body) => {
        await expect((await start('catalog')).call(method, path, body)).resolves.toMatchObject({ status: 400 });
    });

    it('should put in contact who uploads with Vitral', async () => {
        const { call } = await start('connections');

        await expect(call('GET', '/connections')).resolves.toMatchObject({ body: { stunUrls: ['stun:one'] } });
        await expect(call('POST', '/connections', { sdp: 'offer' })).resolves.toMatchObject({
            body: { sdp: 'answer to offer' },
        });
        expect(surco.vitral.requests.at(-1)!.person).toBe(ADA);
    });

    it.each([
        ['catalog', 'GET', '/catalog'],
        ['catalog', 'POST', '/catalog/check'],
        ['uploads', 'POST', '/uploads'],
        ['connections', 'GET', '/connections'],
    ] as const)('should be closed for listeners: %s %s %s', async (kind, method, path) => {
        await expect((await start(kind, false)).call(method, path)).resolves.toMatchObject({ status: 403 });
    });
});
