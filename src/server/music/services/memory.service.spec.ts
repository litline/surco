import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, getDatabase } from '@mocks/database.mock';

import { MemoryService } from './memory.service';

describe('MemoryService', () => {
    let change: () => void;
    let memory: MemoryService;

    beforeEach(async () => {
        vi.useFakeTimers();
        memory = new MemoryService({ listen: async (_channel, told) => void (change = told) });
        await memory.start();
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('should ask once, until something changes or it is too old', async () => {
        const ask = vi.fn(async () => ['one']);

        await Promise.all([memory.of('list', ask), memory.of('list', ask)]);
        await expect(memory.of('list', ask)).resolves.toStrictEqual(['one']);
        expect(ask).toHaveBeenCalledTimes(1);
        await memory.of('other', ask);
        expect(ask).toHaveBeenCalledTimes(2);

        change();
        await memory.of('list', ask);
        expect(ask).toHaveBeenCalledTimes(3);

        vi.advanceTimersByTime(5 * 60_000);
        await memory.of('list', ask);
        expect(ask).toHaveBeenCalledTimes(4);
    });

    it('should not remember what was asked before a change, nor what fails', async () => {
        let answer!: (value: string) => void;
        const old = memory.of('list', () => new Promise<string>((resolve) => (answer = resolve)));

        change();
        const now = memory.of('list', async () => 'new');
        answer('old');
        await expect(old).resolves.toBe('old');
        await expect(now).resolves.toBe('new');
        await expect(memory.of('list', async () => 'newer')).resolves.toBe('new');

        await expect(memory.of('broken', () => Promise.reject(new Error('no')))).rejects.toThrow('no');
        await expect(memory.of('broken', async () => 'mended')).resolves.toBe('mended');
    });

    it('should forget what nobody has asked for lately when there is too much', async () => {
        const big = 'x'.repeat(4_000_000);
        const ask = vi.fn(async () => big);

        await memory.of('first', ask);
        await memory.of('second', ask);
        await memory.of('first', ask);
        await memory.of('third', ask);
        expect(ask).toHaveBeenCalledTimes(3);
        await memory.of('first', ask);
        expect(ask).toHaveBeenCalledTimes(3);
        await memory.of('second', ask);
        expect(ask).toHaveBeenCalledTimes(4);
    });
});

describe('What the database says', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;
    const told = vi.fn();
    /** Whether listeners would see something else after it */
    const changes = async (work: () => Promise<unknown>) => {
        told.mockClear();
        await work();

        return told.mock.calls.length > 0;
    };

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
        await database.listen('catalog', told);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should tell what listeners see, and not what is being prepared', async () => {
        let id = '';
        let ids: string[] = [];

        await expect(changes(async () => ({ id, ids } = await surco.record(['Una', 'Dos'])))).resolves.toBe(false);
        await expect(changes(() => surco.albums.setState(ADA, id, 'published'))).resolves.toBe(true);
        await expect(changes(() => surco.albums.withdrawTrack(ADA, ids[0], true))).resolves.toBe(true);
        await expect(changes(() => surco.views.create(ADA, { name: 'Una vista', filter: {} }))).resolves.toBe(true);
        await expect(changes(() => database.query('update artists set name = $1', ['Otro']))).resolves.toBe(true);

        // What people do is not of everybody
        await expect(changes(() => surco.lists.setFavorite(ADA, ids[1], true))).resolves.toBe(false);
        await expect(changes(() => surco.listen.play(ADA, ids[1]))).resolves.toBe(false);
        await expect(changes(() => surco.albums.setState(ADA, id, 'trashed'))).resolves.toBe(true);
    });
});
