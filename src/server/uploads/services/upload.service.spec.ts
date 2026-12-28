import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';

describe('UploadService', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;
    const wanted = (name: string) => ({ name, path: 'Music', size: name.length, modifiedAt: '2026-12-01T10:00:00.000Z' });

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it('should go on with the one that did not finish', async () => {
        const id = await surco.upload('half.flac', false);

        await expect(surco.uploads.create(BOB, wanted('half.flac'))).resolves.toMatchObject({ id });
        await expect(database.query('select user_id from files')).resolves.toStrictEqual([{ user_id: BOB }]);
        await surco.uploads.complete(id);
        await surco.uploads.complete(id);
        expect(surco.vitral.requests[0].person).toBe(ADA);
    });

    it('should know which ones are already here', async () => {
        const { id, ids } = await surco.record(['One']);
        const half = await surco.upload('half.flac', false);
        const loose = await surco.upload('loose.flac');
        await surco.files.trash(ADA, await surco.upload('gone.flac'));
        const files = ['new.flac', 'half.flac', 'El patio One.flac', 'loose.flac', 'gone.flac'].map(wanted);

        // In Vitral it is called like the song, but its name is remembered here
        expect(surco.vitral.files.get(ids[0])!.name).toBe('One');
        await expect(surco.uploads.known(files)).resolves.toStrictEqual([
            { index: 1, id: half, state: 'arriving' },
            { index: 2, id: ids[0], state: 'arrived', album: { id, title: 'El patio' } },
            { index: 3, id: loose, state: 'arrived' },
        ]);
    });

    it('should only take songs and covers, also when the browser does not know what they are', async () => {
        await expect(surco.uploads.create(ADA, { name: 'one.FLAC', size: 1 })).resolves.toHaveProperty('token');
        await expect(surco.uploads.create(ADA, { name: 'x', type: 'audio/mpeg', size: 1 })).resolves.toHaveProperty('id');
        await expect(surco.uploads.create(ADA, { name: 'x', type: 'image/png', size: 1 })).resolves.toHaveProperty('id');
        await expect(surco.uploads.create(ADA, { name: 'one.pdf', size: 1 })).rejects.toMatchObject({ code: 'NOT_MUSIC' });
    });

    it('should cancel one, unless it has already arrived', async () => {
        const half = await surco.upload('half.flac', false);
        await surco.uploads.cancel(half);
        expect(surco.vitral.files.size).toBe(0);
        await expect(surco.uploads.cancel(half)).rejects.toMatchObject({ status: 404 });

        const whole = await surco.upload('whole.flac');
        await surco.uploads.cancel(whole);
        expect(surco.vitral.files.size).toBe(1);
    });
});
