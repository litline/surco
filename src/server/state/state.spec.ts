import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';

import { StateService } from './services/state.service';

describe('How the catalogue is', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());

    it('should be said in numbers, without who', async () => {
        const surco = await getSurco(database);
        const state = new StateService(database, surco.metrics, surco.devices);
        const { read } = surco.metrics;
        const one = await surco.record(['Uno', 'Dos']);

        await surco.record(['Tres'], { title: 'Otro', artist: 'Smash' });
        await surco.albums.setState(ADA, one.id, 'published');
        await database.query("update tracks set genres = '{Rock}' where file_id = $1", [one.ids[0]]);
        await database.query(
            `insert into plays (user_id, file_id, day) values ($1, $3, current_date), ($2, $3, current_date - 10)`,
            [ADA, BOB, one.ids[0]],
        );
        await surco.sharing.report({ direct: 10, relayed: 0, shared: 90, tries: 1, reached: 1 });
        surco.devices.open(one.id, ADA, '', () => {});
        await state.look();

        // Only what can be listened to
        const lines = [
            ...['surco_songs', 'surco_songs_unlabelled{lacks="genre"}', 'surco_songs_unlabelled{lacks="year"}'],
            ...['surco_records{state="draft"}', 'surco_records{state="published"}', 'surco_records{state="trashed"}'],
            ...['surco_outside_artists{state="waiting"}', 'surco_outside_artists{state="known"}'],
            ...['surco_listeners{days="1"}', 'surco_listeners{days="7"}', 'surco_listeners{days="30"}'],
            ...['surco_sent_bytes{by="devices"}', 'surco_sent_bytes{by="server"}', 'surco_devices'],
        ];
        await expect(Promise.all(lines.map(read))).resolves.toStrictEqual([
            ...[2, 1, 2],
            ...[1, 1, 0],
            ...[1, 0],
            ...[1, 1, 2],
            ...[90, 10, 1],
        ]);
        await expect(read('surco_records_pending')).resolves.toBe(0);

        await surco.albums.setState(ADA, one.id, 'withdrawn');
        await database.query('update albums set dirty = 1 where id = $1', [one.id]);
        await state.look();
        await expect(read('surco_records{state="published"}')).resolves.toBe(0);
        await expect(read('surco_records_pending')).resolves.toBe(1);
        await expect(surco.metrics.text()).resolves.not.toContain(ADA);
    });

    it('should not wait for songs that nobody is going to write', async () => {
        const surco = await getSurco(database);
        const state = new StateService(database, surco.metrics, surco.devices);
        const { id, ids } = await surco.record(['Uno', 'Dos', 'Tres'], { title: 'A medias' });
        const pending = async () => {
            await state.look();

            return {
                metric: await surco.metrics.read('surco_records_pending'),
                record: (await surco.catalog.album(id)).pending,
            };
        };

        await database.query('update albums set dirty = 0');
        await surco.files.trash(ADA, ids[0]);
        await database.query('update files set missing_at = now() where id = $1', [ids[1]]);
        // What is of the record is written on every song, also on these two
        await surco.albums.update(ADA, id, { title: 'A medias, otra vez' });
        await expect(pending()).resolves.toStrictEqual({ metric: 0, record: false });

        await database.query('update tracks set dirty = 1 where file_id = $1', [ids[2]]);
        await expect(pending()).resolves.toStrictEqual({ metric: 1, record: true });
    });
});
