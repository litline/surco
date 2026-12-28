import { getVitral } from '@mocks/vitral.mock';

const RULE = { all: [['kind:audio'], ['published']], none: ['hidden'] };

describe('VitralService', () => {
    let vitral: ReturnType<typeof getVitral>;
    const calls = (name: string) => vitral.requests.filter(({ method, path }) => `${method} ${path}` === name);
    const upload = async (name: string) => {
        const { id } = await vitral.service.createUpload('ada', { name, size: 1 });
        await vitral.service.completeUpload(id);

        return id;
    };

    beforeEach(() => {
        vitral = getVitral();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    it('should not read more than somebody listens to, unless everything is needed', async () => {
        await vitral.service.tags(['kind:audio', 'published', 'hidden']);
        const pages = vi.mocked(fetch).mockClear();
        pages.mockImplementation(async () => {
            const page = pages.mock.calls.length;
            const data = Array.from({ length: 600 }, (_, index) => ({ id: `${page}-${index}` }));

            return Response.json({ data, ...(page < 4 && { next: `${page}` }) });
        });

        await expect(vitral.service.search(RULE)).resolves.toHaveLength(1200);
        expect(pages).toHaveBeenCalledTimes(2);
        pages.mockClear();
        await expect(vitral.service.search(RULE, true)).resolves.toHaveLength(2400);
        expect(pages).toHaveBeenCalledTimes(4);
    });

    it('should create each tag once, whoever asks and whatever its capitals', async () => {
        const [one, other] = await Promise.all([
            vitral.service.tags(['genre:Rock', 'kind:audio']),
            vitral.service.tags(['genre:rock', 'published']),
        ]);

        expect(one[0]).toBe(other[0]);
        expect(vitral.tags.size).toBe(3);
        expect(calls('GET /api/tags')).toHaveLength(1);
    });

    it('should rename a tag, find them by their start and delete them', async () => {
        const [rock] = await vitral.service.tags(['genre:Rock', 'kind:audio']);
        await vitral.service.renameTag('genre:Rock', 'genre:Pop');
        await vitral.service.renameTag('nobody', 'has it');

        await expect(vitral.service.tagsLike('genre:')).resolves.toStrictEqual(new Map([[rock, 'genre:Pop']]));
        await expect(vitral.service.unusedTags()).resolves.toHaveProperty('size', 2);
        await expect(vitral.service.deleteTag(rock)).resolves.toBe(true);
        await expect(vitral.service.deleteTag(rock)).resolves.toBe(true);
        await expect(vitral.service.tagsLike('genre:')).resolves.toStrictEqual(new Map());
    });

    it('should not delete a tag that a folder needs', async () => {
        await vitral.service.folder({ name: 'All', rule: RULE });
        const [audio] = await vitral.service.tags(['kind:audio']);

        await expect(vitral.service.deleteTag(audio)).resolves.toBe(false);
    });

    it('should leave a folder as it is wanted, without repeating anything', async () => {
        const parentId = await vitral.service.folder({ name: 'All', rule: RULE });
        const id = await vitral.service.folder({ name: 'One', parentId, rule: { all: [['a', 'b']] } });

        await expect(vitral.service.folder({ name: 'one', parentId, rule: { all: [['a']] } })).resolves.toBe(id);
        await expect(vitral.service.folder({ id, name: 'Two', parentId, rule: { all: [['a']] } })).resolves.toBe(id);
        await vitral.service.folder({ id, name: 'Two', parentId, rule: { all: [['a']] } });

        expect(calls('POST /api/folders')).toHaveLength(2);
        expect(calls(`PATCH /api/folders/${id}`)).toHaveLength(2);
        expect(Object.keys(vitral.tree())).toStrictEqual(['All', 'All/Two']);
        await vitral.service.deleteFolder(id);
        await vitral.service.deleteFolder(id);
        expect(vitral.folders.size).toBe(1);
    });

    it('should count again only after a change', async () => {
        const folder = await vitral.service.folder({ name: 'All', rule: { all: [['kind:audio']] } });
        const ids = [await upload('one'), await upload('two'), await upload('three')];
        const add = await vitral.service.tags(['kind:audio']);
        await vitral.service.change(ids, { add });

        await expect(vitral.service.counts()).resolves.toStrictEqual(new Map([[folder, 3]]));
        await vitral.service.counts();
        expect(calls('GET /api/folders')).toHaveLength(2);
        // More than one page
        await expect(vitral.service.filesIn(folder)).resolves.toStrictEqual(ids);

        await vitral.service.trash([ids[0]]);
        await vitral.service.trash([ids[0]]);
        await expect(vitral.service.counts()).resolves.toStrictEqual(new Map([[folder, 2]]));
        await vitral.service.restore([ids[0]]);
        await expect(vitral.service.counts()).resolves.toStrictEqual(new Map([[folder, 3]]));
    });

    it('should list everything that there is, and in which state', async () => {
        const [ready, draft, gone] = [await upload('ready'), await upload('draft'), await upload('gone')];
        const { id: half } = await vitral.service.createUpload('ada', { name: 'half', size: 1 });
        await vitral.service.change([ready], {});
        await vitral.service.trash([gone]);
        const { files, trash, uploads } = await vitral.service.inventory();

        expect([...files.keys()]).toStrictEqual([ready, draft]);
        expect([...trash.keys()]).toStrictEqual([gone]);
        expect([...uploads]).toStrictEqual([half]);
        await vitral.service.cancelUpload(half);
        await vitral.service.cancelUpload(half);
    });

    it('should say for whom are the uploads and the connections', async () => {
        await vitral.service.createUpload('ada', { name: 'one', size: 1 });
        await expect(vitral.service.connect('bob', 'offer')).resolves.toStrictEqual({ sdp: 'answer to offer' });
        await expect(vitral.service.node('eve', 'device')).resolves.toMatchObject({ ticket: 'for device' });
        await expect(vitral.service.stunUrls()).resolves.toStrictEqual(['stun:one']);

        expect(vitral.requests.map(({ person }) => person)).toStrictEqual(['ada', 'bob', 'eve', null]);
    });

    it('should ask for another token when this one is not good anymore, only once', async () => {
        vitral.fail(/tags/, { status: 401, body: {} });
        await expect(vitral.service.tags(['one'])).resolves.toHaveLength(1);
        expect(vitral.tokenService.forget).toHaveBeenCalledOnce();

        vitral.fail(/uploads/, { status: 401, body: {} }, 2);
        await expect(vitral.service.completeUpload('x')).rejects.toMatchObject({ status: 503 });
    });

    it.each([
        [{ status: 400, body: { reason: 'Wrong' } }, { status: 400, reason: 'Wrong' }],
        [{ status: 404, body: {} }, { status: 404 }],
        [{ status: 409, body: { code: 'QUOTA_EXCEEDED' } }, { status: 409, code: 'QUOTA_EXCEEDED' }],
        [{ status: 500, body: {} }, { status: 503 }],
        [new TypeError('fetch failed'), { status: 503 }],
    ])('should translate %j', async (answer, error) => {
        vitral.fail(/uploads/, answer);

        await expect(vitral.service.createUpload('ada', { name: 'one', size: 1 })).rejects.toMatchObject(error);
    });

    it('should not remember a failure', async () => {
        vitral.fail(/GET \/api\/(tags|folders)/, { status: 500 }, 1);
        await expect(vitral.service.tags(['one'])).rejects.toMatchObject({ status: 503 });
        await expect(vitral.service.tags(['one'])).resolves.toHaveLength(1);
        vitral.fail(/GET \/api\/folders/, { status: 500 }, 1);
        await expect(vitral.service.counts()).rejects.toMatchObject({ status: 503 });
        await expect(vitral.service.counts()).resolves.toHaveProperty('size', 0);
    });

    it('should not wait for ever', async () => {
        vi.useFakeTimers();
        vi.mocked(fetch).mockImplementation(() => new Promise(() => undefined));
        const waiting = expect(vitral.service.stunUrls()).rejects.toMatchObject({ status: 503 });
        await vi.advanceTimersByTimeAsync(31_000);
        await waiting;
    });
});
