import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { CatalogController } from './catalog/controllers/catalog.controller';
import { ViewsController } from './catalog/controllers/views.controller';
import { AlbumsController } from './music/controllers/albums.controller';
import { CoversController } from './music/controllers/covers.controller';
import { MusicController } from './music/controllers/music.controller';
import { AccessController } from './people/controllers/access.controller';
import { PeopleService } from './people/services/people.service';
import { TasteController } from './taste/controllers/taste.controller';
import { ConnectionsController } from './uploads/controllers/connections.controller';
import { UploadsController } from './uploads/controllers/uploads.controller';

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]).toString('base64');

describe('The API', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    /** Curators see more covers than listeners */
    const start = async (
        kind: 'access' | 'catalog' | 'connections' | 'explore' | 'listening' | 'music' | 'uploads' | 'views',
        curator = true,
    ) => {
        const guard = getGuard(curator ? [] : ['catalog:manage', 'members']);
        const access = { permissions: async () => new Set(curator ? (['catalog:manage'] as const) : []) };

        switch (kind) {
            case 'catalog':
                return serve(
                    new CatalogController(guard, surco.catalog, surco.albums, surco.files, surco.check, {
                        ready: true,
                        compare: async ({ title, artist, songs }) => ({ title, artist, songs: songs.map((song) => ({ track: 1, ...song })), url: 'http://music' }),
                        homonyms: async (records) => records.map((_, record) => ({ record })),
                        suggest: async (id: string) =>
                            id === ADA ? undefined : { title: 'B', artist: 'A', genres: ['Rock'], url: 'http://music' },
                    }),
                );
            case 'explore':
                return serve(new TasteController(guard, surco.explore));
            case 'uploads':
                return serve(new UploadsController(guard, surco.uploads));
            case 'views':
                return serve(new ViewsController(guard, surco.views, surco.names));
            case 'listening':
                return serve(new MusicController(guard, surco.music, surco.artists, surco.songs, surco.listen));
            case 'access':
                return serve(
                    new AccessController(
                        guard,
                        { profiles: async () => ({ application: 'surco', profiles: [] }) },
                        new PeopleService(database),
                    ),
                );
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

    it('should let who only keeps the catalogue change a cover, but not bring songs', async () => {
        const { call } = await serve(new UploadsController(getGuard(['uploads:manage']), surco.uploads));
        const listener = await serve(new UploadsController(getGuard(['catalog:manage']), surco.uploads));

        await expect(call('POST', '/uploads', { name: 'one.flac', size: 3 })).resolves.toMatchObject({ status: 403 });
        // Whatever it says that it is, its name is of a song
        await expect(call('POST', '/uploads', { name: 'one.mp3', size: 3, type: 'image/png' })).resolves.toMatchObject({
            status: 403,
        });
        await expect(call('POST', '/uploads', { name: 'notes.txt', size: 3 })).resolves.toMatchObject({ status: 400 });
        const { status, body } = await call('POST', '/uploads', { name: 'cover.png', size: 3, type: 'image/png' });
        expect(status).toBe(201);
        await expect(call('POST', `/uploads/${body.id}/complete`)).resolves.toMatchObject({ status: 204 });
        // Bringing songs without being able to write them is nothing
        await expect(listener.call('POST', '/uploads', { name: 'one.flac', size: 3 })).resolves.toMatchObject({
            status: 403,
        });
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
        await expect(catalog.call('GET', '/catalog/vocabulary')).resolves.toMatchObject({
            body: { artists: ['A', 'Triana'], suggestions: true },
        });
        await expect(catalog.call('GET', `${path}/suggestion`)).resolves.toMatchObject({
            body: { suggestion: { title: 'B', genres: ['Rock'] } },
        });
        const wanted = { title: 'B', artist: 'A', songs: [{ title: 'One', disc: 1, duration: 3 }] };
        await expect(catalog.call('POST', '/catalog/edition', wanted)).resolves.toMatchObject({
            body: { edition: { title: 'B', songs: [{ title: 'One', track: 1 }] } },
        });
        const records = [{ artistId: ADA, songs: ['One'] }];
        await expect(catalog.call('POST', '/catalog/homonyms', { records })).resolves.toMatchObject({
            body: { others: [{ record: 0 }] },
        });
        await expect(catalog.call('POST', '/catalog/homonyms', { records: [{ songs: ['One'] }] })).resolves.toMatchObject({ status: 400 });
        await expect(catalog.call('POST', '/catalog/edition', { ...wanted, songs: [] })).resolves.toMatchObject({ status: 400 });
        await expect(catalog.call('GET', `/catalog/albums/${ADA}/suggestion`)).resolves.toMatchObject({ status: 200, body: {} });
    });

    it('should only make new drafts with a key', async () => {
        const { id } = await surco.record(['Uno']);
        const enter = { handle: (_request: unknown, response: { locals: object }, next: () => void) => {
            Object.assign(response.locals, { session: { id: 'key', user: { id: ADA, name: 'Ada' }, onlyDrafts: true } });
            next();
        } };
        const { call } = await serve(
            new CatalogController({ can: () => enter as never }, surco.catalog, surco.albums, surco.files, surco.check, {} as never),
        );
        const album = async (name: string) => ({
            ...{ title: 'B', artist: 'A', type: 'album', songs: [surco.song(await surco.upload(name), 'One')] },
        });

        await expect(call('POST', '/catalog/albums', { ...(await album('1.mp3')), albumId: id })).resolves.toMatchObject({ status: 403 });
        await expect(
            call('POST', '/catalog/albums', { ...(await album('2.mp3')), aliases: [{ artist: 'A', other: 'B' }] }),
        ).resolves.toMatchObject({ status: 403 });
        await expect(call('POST', '/catalog/albums', await album('3.mp3'))).resolves.toMatchObject({
            ...{ status: 201, body: { state: 'draft' } },
        });
    });

    it('should say how many songs lack a genre or a year', async () => {
        const { id } = await surco.record(['Uno', 'Dos']);
        const { call } = await start('catalog');
        const lacking = async (genres: string[], year: number | null) => {
            await database.query('update tracks set genres = $1, year = $2 where title = $3 and album_id = $4', [
                ...[genres, year, 'Uno', id],
            ]);

            return (await call('GET', '/catalog')).body.albums.find((album: { id: string }) => album.id === id);
        };

        await database.query("update tracks set genres = '{Rock}', year = 1975 where album_id = $1", [id]);
        await expect(lacking(['Rock'], 1975)).resolves.toMatchObject({ unlabelled: 0, undated: 0 });
        await expect(lacking([], 1975)).resolves.toMatchObject({ unlabelled: 1, undated: 0 });
        await expect(lacking(['Rock'], null)).resolves.toMatchObject({ unlabelled: 1, undated: 1 });
    });

    it('should let find and listen to a song', async () => {
        const { ids, id } = await surco.record(['Uno']);
        await surco.albums.setState(ADA, id, 'published');
        const { call } = await start('listening', false);
        const [{ id: artist }] = (await call('GET', '/artists')).body;

        await expect(call('GET', '/artists?limit=1')).resolves.toMatchObject({ body: [{ id: artist }] });
        await expect(call('GET', `/artists?after=${artist}`)).resolves.toMatchObject({ body: [] });
        await expect(call('GET', '/artists?limit=101')).resolves.toMatchObject({ status: 400 });
        await expect(call('GET', '/artists/highlights')).resolves.toMatchObject({ body: { yours: [], fresh: [{ id: artist }] } });
        await expect(call('GET', `/artists/${artist}`)).resolves.toMatchObject({ body: { records: [{ id }] } });
        await expect(call('GET', `/songs?artists=${artist}&types=album&types=ep`)).resolves.toMatchObject({
            body: { songs: [{ id: ids[0] }], more: false },
        });
        await expect(call('GET', '/filters')).resolves.toMatchObject({ body: { types: ['album'] } });
        await expect(call('GET', '/search?q=UNO')).resolves.toMatchObject({ body: { songs: [{ title: 'Uno' }] } });
        await expect(call('GET', `/tracks/${ids[0]}/download`)).resolves.toMatchObject({ body: { partSize: 65_536 } });
        // The apps of before say nothing else
        await expect(call('POST', `/tracks/${ids[0]}/plays`)).resolves.toMatchObject({ status: 204 });
        for (const body of [{ from: 'mix' }, { from: 'mix', skipped: true }]) {
            await expect(call('POST', `/tracks/${ids[0]}/plays`, body)).resolves.toMatchObject({ status: 204 });
        }
        await expect(call('POST', `/tracks/${ids[0]}/plays`, { from: 'x' })).resolves.toMatchObject({ status: 400 });
        await expect(surco.metrics.read('surco_plays_total{from="other",new="yes"}')).resolves.toBe(1);
        await expect(surco.metrics.read('surco_plays_total{from="mix",new="no"}')).resolves.toBe(1);
        await expect(surco.metrics.read('surco_skips_total{from="mix"}')).resolves.toBe(1);
        // What was left was not listened to
        await expect(database.query('select sum(times) as times from plays')).resolves.toStrictEqual([{ times: 2 }]);
        await expect(call('GET', '/home')).resolves.toMatchObject({ body: { recent: [{ id }], views: [] } });

        for (const wrong of ['/songs?order=random', '/songs?decades=1965', '/songs?artists=me', '/search', '/views/1']) {
            await expect(call('GET', wrong)).resolves.toMatchObject({ status: 400 });
        }
    });

    it('should let put views in the first screen', async () => {
        const { call } = await start('views');
        const { status, body } = await call('POST', '/catalog/views', { name: 'Pop', filter: { genres: ['Pop'] } });

        expect(status).toBe(201);
        expect(body).toMatchObject({ name: 'Pop', tracks: 0, order: 'published' });
        const path = `/catalog/views/${body.id}`;
        await expect(call('PATCH', path, { text: 'De siempre' })).resolves.toMatchObject({
            status: 200,
            body: { text: 'De siempre', filter: { genres: ['Pop'] } },
        });
        await expect(call('PUT', `${path}/cover`, { small: WEBP, large: WEBP })).resolves.toMatchObject({
            body: { coverId: expect.any(String) },
        });
        await expect(call('PUT', '/catalog/views/order', { ids: [body.id] })).resolves.toMatchObject({ status: 204 });

        await surco.record(['Una'], { title: 'Solo', artist: 'Kami' });
        const [{ id: kami }] = await database.query<{ id: string }>(`select id from artists where name = 'Kami'`);
        const names = { names: ['Kamikaze'], also: [], groups: [], members: [] };
        await expect(call('PUT', `/catalog/artists/${kami}`, names)).resolves.toMatchObject({ status: 200, body: names });
        await expect(call('GET', `/catalog/artists/${kami}`)).resolves.toMatchObject({ body: { name: 'Kami', ...names } });
        await expect(call('PUT', `/catalog/artists/${kami}`, { names: [] })).resolves.toMatchObject({ status: 400 });
        for (const wrong of [{ to: { name: 'Kami' }, albums: [ADA] }, { to: { name: 'Kami', detail: ' ' }, albums: [ADA] }, { to: 'Kami', albums: [] }]) {
            await expect(call('POST', `/catalog/artists/${kami}/split`, wrong)).resolves.toMatchObject({ status: 400 });
        }
        const split = { to: { name: 'Kami', detail: 'Chile' }, albums: [ADA] };
        await expect(call('POST', `/catalog/artists/${kami}/split`, split)).resolves.toMatchObject({ status: 404 });
        await expect(call('GET', '/catalog/views')).resolves.toMatchObject({ body: [{ id: body.id }] });
        await expect(call('PATCH', path, { limit: 25 })).resolves.toMatchObject({ body: { limit: 25 } });
        await expect(call('PATCH', path, { limit: 501 })).resolves.toMatchObject({ status: 400 });
        await expect(call('PATCH', path, { filter: { genre: 'Pop' } })).resolves.toMatchObject({ status: 400 });
        await expect(call('DELETE', path)).resolves.toMatchObject({ status: 204 });
        await expect(call('PUT', `/catalog/artists/${ADA}/photo`, { small: WEBP, large: WEBP })).resolves.toMatchObject({
            status: 404,
        });
    });

    it('should say who has entered', async () => {
        await expect((await start('access')).call('GET', '/access')).resolves.toMatchObject({
            body: {
                application: 'surco',
                people: [{ id: ADA, name: 'Ada', email: 'ada@example.com', lastSeenAt: expect.any(String) }, { name: 'Bob' }],
            },
        });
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

    it('should put in contact who uploads, or listens, with Vitral', async () => {
        const { call } = await start('connections', false);

        await expect(call('GET', '/connections')).resolves.toMatchObject({ body: { stunUrls: ['stun:one'] } });
        await expect(call('POST', '/connections', { sdp: 'offer' })).resolves.toMatchObject({
            body: { sdp: 'answer to offer' },
        });
        const endpoint = 'e'.repeat(64);
        await expect(call('POST', '/connections/node', { endpoint })).resolves.toMatchObject({
            body: { ticket: `for ${endpoint}` },
        });
        await expect(call('POST', '/connections/node', { endpoint: 'x' })).resolves.toMatchObject({ status: 400 });
        expect(surco.vitral.requests.at(-1)!.person).toBe(ADA);
    });

    it.each([
        ['catalog', 'GET', '/catalog'],
        ['catalog', 'POST', '/catalog/check'],
        ['uploads', 'POST', '/uploads'],
        ['views', 'GET', '/catalog/views'],
        ['access', 'GET', '/access'],
    ] as const)('should be closed for listeners: %s %s %s', async (kind, method, path) => {
        await expect((await start(kind, false)).call(method, path)).resolves.toMatchObject({ status: 403 });
    });
});
