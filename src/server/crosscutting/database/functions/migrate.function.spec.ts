import { PGlite } from '@electric-sql/pglite';

import { getDatabase, wrap } from '@mocks/database.mock';

import { MIGRATIONS } from '../migrations';
import { migrate } from './migrate.function';

describe('migrate', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let before: string[][];

    beforeAll(async () => {
        database = await getDatabase();
        const applied = await database.query('select version from migrations');
        before = applied.map(() => ['this is not SQL, and it already ran']);
    });
    afterAll(() => database.close());

    it('should leave everything as it was when one fails', async () => {
        await expect(migrate(database, [...before, ['create table half (id int)', 'broken']])).rejects.toThrow();
        await expect(database.query('select * from half')).rejects.toThrow('does not exist');
    });

    it('should run only the ones that are missing', async () => {
        await expect(migrate(database, [...before, ['create table later (id int)']])).resolves.toBe(1);
        await expect(migrate(database, [...before, ['neither is this']])).resolves.toBe(0);
        await expect(database.query('select * from later')).resolves.toStrictEqual([]);
    });

    it('should keep who is who when two artists begin to be able to have the same name', async () => {
        const lite = new PGlite();
        const old = wrap(lite);
        const id = (number: number) => `aaaaaaaa-0000-4000-8000-00000000000${number}`;

        await migrate(old, MIGRATIONS.slice(0, 12));
        await old.query(`insert into artists (id, name, key) values ($1, 'Kamikaze', 'kamikaze'), ($2, 'Kami', 'kami')`, [id(1), id(2)]);
        // The second one became the first one, and there was another one that is not there anymore
        await old.query(
            `insert into artist_names (key, name, artist_id, former_id) values ('kami', 'Kami', $1, $2), ('kmk', 'KMK', $1, $3),
                ('kamika', 'Kamika', $1, null)`,
            [id(1), id(2), id(3)],
        );
        await migrate(old);

        await expect(old.query('select id, called, detail, tagged from artists order by id')).resolves.toStrictEqual([
            { id: id(1), called: 'kamikaze', detail: '', tagged: false },
            { id: id(2), called: id(2), detail: '', tagged: false },
        ]);
        await expect(old.query('select id, artist_id as now from former_artists order by id')).resolves.toStrictEqual([
            { id: id(2), now: id(1) },
            { id: id(3), now: id(1) },
        ]);
        await expect(old.query('select key from artist_names')).resolves.toHaveLength(3);
        await old.query(`insert into artists (id, name, key, detail, called) values ($1, 'Kami', 'kami', 'Chile', 'kami (chile)')`, [id(4)]);
        await expect(
            old.query(`insert into artists (id, name, key, called) values ($1, 'Kamikaze', 'kamikaze', 'kamikaze')`, [id(5)]),
        ).rejects.toThrow('artists_called');
        await lite.close();
    });
});
