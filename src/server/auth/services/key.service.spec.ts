import { ADA, addPeople, getDatabase } from '@mocks/database.mock';
import { getGuard, serve } from '@mocks/serve.mock';

import { Permission } from '../../../package';

import { isForKeys } from '../consts/key-routes.const';
import { KeysController } from '../controllers/keys.controller';
import { Guard } from '../middlewares/guard.middleware';

import { KeyService } from './key.service';

describe('Keys to upload', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let keys: KeyService;

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
        keys = new KeyService(database);
    });
    afterAll(() => database.close());
    beforeEach(() => database.query('delete from upload_keys'));

    it('should be of somebody, and never be written as they are', async () => {
        const { key, ...made } = await keys.create(ADA, ' My computer ');

        expect(key).toMatch(/^surco_[\w-]{43}$/);
        await expect(keys.all(ADA)).resolves.toStrictEqual([made]);
        expect(made).toMatchObject({ name: 'My computer' });
        expect(JSON.stringify(await database.query('select * from upload_keys'))).not.toContain(key);

        await expect(keys.get(key)).resolves.toMatchObject({ id: made.id, user: { id: ADA }, onlyDrafts: true });
        await expect(keys.all(ADA)).resolves.toMatchObject([{ usedAt: expect.any(String) }]);
        await expect(keys.get(`${key}a`)).resolves.toBeUndefined();
        await expect(keys.get('token')).resolves.toBeUndefined();
    });

    it('should stop working', async () => {
        const [one, other] = [await keys.create(ADA, 'One'), await keys.create(ADA, 'Other')];

        await expect(keys.delete('bbbbbbbb-0000-4000-8000-000000000009', one.id)).rejects.toMatchObject({ status: 404 });
        await keys.delete(ADA, one.id);
        await expect(keys.get(one.key)).resolves.toBeUndefined();
        await database.query(`update upload_keys set expires_at = now() - interval '1 second'`);
        await expect(keys.get(other.key)).resolves.toBeUndefined();
        await expect(keys.all(ADA)).resolves.toStrictEqual([]);

        for (let count = 0; count < 10; count++) {
            await keys.create(ADA, 'Many');
        }

        await expect(keys.create(ADA, 'More')).rejects.toMatchObject({ status: 409, code: 'TOO_MANY_KEYS' });
    });

    it('should be made and deleted from a screen', async () => {
        const { call } = await serve(new KeysController(getGuard(), keys));
        const made = await call('POST', '/keys', { name: 'One' });

        expect(made).toMatchObject({ status: 201, body: { name: 'One', key: expect.stringMatching(/^surco_/) } });
        expect(made.headers.get('cache-control')).toBe('no-store');
        await expect(call('POST', '/keys', { name: ' ' })).resolves.toMatchObject({ status: 400 });
        const { body } = await call('GET', '/keys');
        expect(body).toHaveLength(1);
        expect(body[0]).not.toHaveProperty('key');
        await expect(call('DELETE', `/keys/${body[0].id}`)).resolves.toMatchObject({ status: 204 });
        await expect((await serve(new KeysController(getGuard(['uploads:manage']), keys))).call('GET', '/keys')).resolves.toMatchObject({
            status: 403,
        });
    });

    it('should only open what is needed to make a draft', async () => {
        const id = 'aaaaaaaa-0000-4000-8000-000000000001';
        const open = [
            ...['GET /api/catalog/vocabulary', 'POST /api/catalog/albums', 'POST /api/uploads', 'POST /api/uploads/known'],
            ...[`POST /api/uploads/${id}/complete`, 'GET /api/connections', 'POST /api/connections'],
            ...['POST /api/imports/next', `PATCH /api/imports/${id}`],
        ];
        const closed = [
            ...['GET /api/catalog', 'GET /api/me', 'GET /api/keys', 'POST /api/keys', 'POST /api/catalog/check'],
            ...[`PATCH /api/catalog/albums/${id}`, `PUT /api/catalog/albums/${id}/state`, `DELETE /api/catalog/files/${id}`],
            ...[`DELETE /api/uploads/${id}`, 'POST /api/uploads/x/complete', 'POST /api/catalog/albums/', 'GET /api/songs'],
            ...['GET /api/imports', 'POST /api/imports', `DELETE /api/imports/${id}`, `POST /api/imports/${id}/retry`],
            ...['POST /api/connections/node', 'DELETE /api/catalog/albums', 'POST /x/api/uploads'],
        ];
        const ask = (route: string) => isForKeys(...(route.split(' ') as [string, string]));

        expect(open.filter((route) => !ask(route))).toStrictEqual([]);
        expect(closed.filter(ask)).toStrictEqual([]);
        expect(isForKeys('GET', '/api/catalog/vocabulary?a=/b')).toBe(true);
    });

    it('should never be more than its owner, nor than a key', async () => {
        const { key } = await keys.create(ADA, 'One');
        const permissions = vi.fn().mockResolvedValue(new Set<Permission>(['use', 'catalog:manage', 'uploads:manage']));
        const get = vi.fn().mockResolvedValue({ id: 'session', user: { id: ADA, name: 'Ada' } });
        const guard = new Guard({ get }, { permissions }, { publicUrl: 'http://localhost' }, keys);
        const { call } = await serve({
            path: '/api',
            middlewares: { before: [guard.can('catalog:manage')] },
            routes: (['get', 'post'] as never[]).flatMap((method) =>
                ['/catalog/albums', '/catalog/vocabulary'].map((path) => ({
                    ...{ method, path, action: (_request: unknown, response: { json(body: object): void }) => response.json({}) },
                })),
            ) as never,
        });
        const headers = { authorization: `Bearer ${key}`, cookie: 'surco_session=token' };

        await expect(call('POST', '/api/catalog/albums', {}, headers)).resolves.toMatchObject({ status: 200 });
        // Its cookie could, and it does not count
        await expect(call('GET', '/api/catalog/albums', undefined, headers)).resolves.toMatchObject({ status: 403 });
        expect(get).not.toHaveBeenCalled();
        await expect(
            call('POST', '/api/catalog/albums', {}, { ...headers, authorization: 'Bearer surco_other' }),
        ).resolves.toMatchObject({ status: 401 });
        permissions.mockResolvedValue(new Set(['use']));
        await expect(call('POST', '/api/catalog/albums', {}, headers)).resolves.toMatchObject({ status: 403 });
    });
});
