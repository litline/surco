import { AccessService } from './access.service';

type Tuple = { namespace: string; object: string; relation: string; subject_id: string };

const reply = (body: unknown, status = 200) => Promise.resolve(new Response(JSON.stringify(body), { status }));

describe('AccessService', () => {
    const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
    let service: AccessService;

    /** Keto that allows `<object> <relation>` to everybody */
    const keto = (...allowed: string[]) =>
        fetchMock.mockImplementation((_url, { body }) => {
            const { tuples } = JSON.parse(body as string) as { tuples: Tuple[] };
            expect(tuples.length).toBeLessThanOrEqual(10);

            return reply({
                results: tuples.map(({ object, relation }) => ({ allowed: allowed.includes(`${object} ${relation}`) })),
            });
        });
    const can = async (...allowed: string[]) => {
        keto(...allowed);

        return [...(await service.permissions(allowed.join()))].sort();
    };

    beforeEach(() => {
        vi.stubGlobal('fetch', fetchMock);
        vi.useFakeTimers();
        service = new AccessService({ ketoReadUrl: 'http://keto', ketoApplication: 'surco' });
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('should ask Keto for each part', async () => {
        await expect(can('surco use')).resolves.toStrictEqual(['use']);
        await expect(can('surco use', 'surco/catalog update')).resolves.toStrictEqual(['catalog:manage', 'use']);
        await expect(can('surco use', 'surco/catalog update', 'surco/uploads update')).resolves.toStrictEqual([
            ...['catalog:manage', 'uploads:manage', 'use'],
        ]);
        await expect(can('surco use', 'surco manageMembers')).resolves.toStrictEqual(['members', 'use']);
    });

    it('should give nothing without the door, and everything to who administrates', async () => {
        await expect(can('surco/catalog update')).resolves.toStrictEqual([]);
        await expect(can('surco configure')).resolves.toStrictEqual([
            ...['catalog:manage', 'configure', 'members', 'uploads:manage', 'use'],
        ]);
    });

    it('should remember the answer for a moment', async () => {
        keto('surco use');
        await service.permissions('ada');
        keto();
        vi.advanceTimersByTime(29_000);
        await expect(service.permissions('ada')).resolves.toStrictEqual(new Set(['use']));
        vi.advanceTimersByTime(2_000);
        await expect(service.permissions('ada')).resolves.toStrictEqual(new Set());
    });

    it('should tell which profiles there are, and who has them', async () => {
        const role = (name: string) => ({ namespace: 'Role', object: name, relation: '' });
        const tuples: Record<string, object[]> = {
            surco: [
                { object: 'surco', relation: 'app.use', subject_set: role('surco/listener') },
                { object: 'surco', relation: 'app.use', subject_set: role('surco/curator') },
                { object: 'surco', relation: 'app.manage_members', subject_set: role('surco/curator') },
                // Neither of them is a profile of Surco
                { object: 'surco', relation: 'app.use', subject_set: role('bia/admin') },
                { object: 'surco', relation: 'app.audit', subject_set: role('surco/listener') },
                { object: 'surco', relation: 'app.use', subject_id: 'eve' },
            ],
            'surco/catalog': [{ object: 'surco/catalog', relation: 'editors_role', subject_set: role('surco/curator') }],
            'surco/listener': [
                { object: 'surco/listener', relation: 'members_user', subject_id: 'ada' },
                { object: 'surco/listener', relation: 'members_user', subject_id: 'ada' },
            ],
        };
        keto('surco use');
        await service.permissions('ada');
        fetchMock.mockImplementation((url) => {
            const { searchParams } = new URL(url);
            const found = tuples[searchParams.get('object')!] ?? [];
            const second = searchParams.has('page_token');

            // In two pages
            return reply({ relation_tuples: second ? found.slice(1) : found.slice(0, 1), next_page_token: second ? '' : '2' });
        });

        await expect(service.profiles()).resolves.toStrictEqual({
            application: 'surco',
            profiles: [
                { name: 'curator', permissions: ['use', 'members', 'catalog:manage'], members: [] },
                { name: 'listener', permissions: ['use'], members: ['ada'] },
            ],
        });
        // Whoever has just lost something does not keep it
        keto();
        await expect(service.permissions('ada')).resolves.toStrictEqual(new Set());
    });

    it('should let nobody in when Keto does not answer, and try again with the next one', async () => {
        fetchMock.mockRejectedValue(new TypeError('fetch failed'));
        await expect(service.permissions('ada')).rejects.toMatchObject({ status: 503 });

        fetchMock.mockImplementation(() => reply({}, 500));
        await expect(service.permissions('ada')).rejects.toMatchObject({ status: 503 });

        keto('surco use');
        await expect(service.permissions('ada')).resolves.toStrictEqual(new Set(['use']));
    });
});
