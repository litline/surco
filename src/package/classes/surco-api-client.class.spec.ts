import { SurcoApiClient } from './surco-api-client.class';
import { SurcoApiError } from './surco-api-error.class';

const BASE_URL = 'https://surco.test';

describe('SurcoApiClient', () => {
    const fetchMock = vi.fn();
    const answer = (status: number, body?: object) =>
        fetchMock.mockResolvedValue(new Response(body && JSON.stringify(body), { status }));
    const lastRequest = () => fetchMock.mock.calls.at(-1)![0] as Request;

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
    });

    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should return what the API answers', async () => {
        answer(200, [{ id: 'patio' }]);

        await expect(new SurcoApiClient(BASE_URL).albums.list()).resolves.toStrictEqual([{ id: 'patio' }]);
        expect(lastRequest().url).toBe(`${BASE_URL}/api/albums`);
        expect(lastRequest().headers.has('cookie')).toBe(false);
    });

    it('should send the cookie of the user from a server', async () => {
        answer(200, {});

        await new SurcoApiClient(BASE_URL, { cookie: 'session=1' }).me();

        expect(lastRequest().headers.get('cookie')).toBe('session=1');
    });

    it('should call each operation of the contract', async () => {
        const client = new SurcoApiClient(BASE_URL);
        const { albums, catalog, connections, uploads } = client;
        const songs = [
            { id: 'one', title: 'Luminosa mañana', artists: ['Triana'], disc: 1, genres: [], moods: [], tags: [] },
        ];
        const calls: [() => Promise<unknown>, string, unknown?][] = [
            [() => client.healthCheck(), 'GET /health-check'],
            [() => albums.get('patio'), 'GET /api/albums/patio'],
            [() => catalog.get(), 'GET /api/catalog'],
            [() => catalog.check(), 'POST /api/catalog/check'],
            [() => catalog.vocabulary(), 'GET /api/catalog/vocabulary'],
            [
                () => catalog.create({ title: 'El patio', artist: 'Triana', type: 'album', songs }),
                'POST /api/catalog/albums',
                { title: 'El patio', artist: 'Triana', type: 'album', songs },
            ],
            [() => catalog.album('patio'), 'GET /api/catalog/albums/patio'],
            [() => catalog.update('patio', { title: 'Otro' }), 'PATCH /api/catalog/albums/patio', { title: 'Otro' }],
            [
                () => catalog.setState('patio', 'published'),
                'PUT /api/catalog/albums/patio/state',
                { state: 'published' },
            ],
            [
                () => catalog.setCover('patio', { small: 'c21hbGw=', large: 'bGFyZ2U=' }),
                'PUT /api/catalog/albums/patio/cover',
                { small: 'c21hbGw=', large: 'bGFyZ2U=' },
            ],
            [() => catalog.withdrawTrack('one', true), 'PATCH /api/catalog/tracks/one', { withdrawn: true }],
            [() => catalog.deleteFile('one'), 'DELETE /api/catalog/files/one'],
            [() => catalog.restoreFile('one'), 'POST /api/catalog/files/one/restore'],
            [() => uploads.known([]), 'POST /api/uploads/known', { files: [] }],
            [() => uploads.complete('one'), 'POST /api/uploads/one/complete'],
            [() => uploads.cancel('one'), 'DELETE /api/uploads/one'],
            [() => connections.settings(), 'GET /api/connections'],
            [() => connections.connect('offer'), 'POST /api/connections', { sdp: 'offer' }],
        ];

        for (const [call, expected, body] of calls) {
            answer(200, {});
            await call();
            const request = lastRequest();

            expect(`${request.method} ${new URL(request.url).pathname}`).toBe(expected);
            expect(JSON.parse((await request.text()) || 'null') ?? undefined).toStrictEqual(body);
        }
    });

    it('should reject with the status, the code and the reason', async () => {
        answer(409, { code: 'QUOTA_EXCEEDED', message: 'Conflict', reason: 'There is no space' });

        const error = await new SurcoApiClient(BASE_URL).catalog.get().catch((reason) => reason);

        expect(error).toBeInstanceOf(SurcoApiError);
        expect(error).toMatchObject({ status: 409, code: 'QUOTA_EXCEEDED', reason: 'There is no space' });
    });

    it('should reject answers without body', async () => {
        answer(502);

        await expect(new SurcoApiClient(BASE_URL).me()).rejects.toMatchObject({ status: 502, reason: undefined });
    });
});
