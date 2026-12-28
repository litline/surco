import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, getDatabase } from '@mocks/database.mock';

import { ArtistNamesUpdate } from '../../package';

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]).toString('base64');

describe('Who is who', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const named = (all: { name: string }[]) => all.map(({ name }) => name);
    const titles = (all: { title: string }[]) => all.map(({ title }) => title);
    const artist = async (name: string) =>
        (await database.query<{ id: string }>('select id from artists where name = $1', [name]))[0].id;
    /** A record that listeners see, with one song where `guests` also play */
    const publish = async (title: string, by: string, guests: string[] = [], more = {}) => {
        const song = surco.song(await surco.upload(`${title}.flac`), `${title} uno`, { artists: [by, ...guests] });
        const id = await surco.albums.create(ADA, { title, artist: by, type: 'album', songs: [song], ...more });
        await surco.albums.setState(ADA, id, 'published');

        return { id, song: song.id };
    };
    const write = async (name: string, changes: Partial<ArtistNamesUpdate>) => {
        const id = await artist(name);
        const { names, also, groups, members } = await surco.names.one(id);

        await surco.names.update(ADA, id, {
            ...{ names, also: named(also), groups: named(groups), members: named(members) },
            ...changes,
        });

        return surco.names.one(id);
    };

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

    it('should show who signs with two names in both pages, each one with its records', async () => {
        await publish('Grandes', 'CPV', ['Kamikaze']);
        await publish('Solo', 'Kamikaze');
        await publish('Semillas', 'Kiki Sound', ['Morodo']);
        await write('Kamikaze', { also: ['kiki sound'], groups: ['CPV'] });

        const kamikaze = await surco.artists.one(await artist('Kamikaze'));
        expect(titles(kamikaze.records)).toStrictEqual(['Solo']);
        expect(kamikaze.also).toMatchObject([{ name: 'Kiki Sound', albums: 1, records: [{ title: 'Semillas' }] }]);
        expect(named(kamikaze.groups)).toStrictEqual(['CPV']);
        const kiki = await surco.artists.one(await artist('Kiki Sound'));
        expect(kiki.also).toMatchObject([{ name: 'Kamikaze', records: [{ title: 'Solo' }] }]);
        expect(kiki.groups).toStrictEqual([]);
        expect(named((await surco.artists.one(await artist('CPV'))).members)).toStrictEqual(['Kamikaze']);

        // Who looks for one finds both, first the one that is called like that
        expect(named((await surco.songs.search('kiki')).artists)).toStrictEqual(['Kiki Sound', 'Kamikaze']);
        const { artists } = await surco.songs.filters();
        expect(artists.find(({ name }) => name === 'Kamikaze')).toMatchObject({ also: ['Kiki Sound'] });
        expect(artists.find(({ name }) => name === 'CPV')).not.toHaveProperty('also');
    });

    it('should not show who has nothing published', async () => {
        await publish('Solo', 'Kamikaze');
        await surco.record(['Nada'], { title: 'Borrador', artist: 'Kiki Sound' });
        await write('Kamikaze', { also: ['Kiki Sound'], groups: ['Kiki Sound'] });

        await expect(surco.artists.one(await artist('Kamikaze'))).resolves.toMatchObject({ also: [], groups: [] });
        expect((await surco.songs.filters()).artists[0]).not.toHaveProperty('also');
    });

    it('should give every song of a person, whatever name it has, and only then', async () => {
        await publish('Solo', 'Kamikaze', ['Ana']);
        await publish('Semillas', 'Kiki Sound', ['Ana']);
        await publish('Otra', 'Kiki Sound');
        const [kamikaze, ana] = [await artist('Kamikaze'), await artist('Ana')];
        const view = await surco.views.create(ADA, { name: 'Kami', filter: { artists: [kamikaze], everyName: true } });
        const find = async (filter: object) => titles((await surco.songs.songs(filter, 'title')).songs);
        expect((await surco.views.one(view)).tracks).toBe(1);

        await write('Kamikaze', { also: ['Kiki Sound'] });

        await expect(find({ artists: [kamikaze] })).resolves.toStrictEqual(['Solo uno']);
        await expect(find({ artists: [kamikaze], everyName: true })).resolves.toStrictEqual([
            'Otra uno',
            'Semillas uno',
            'Solo uno',
        ]);
        await expect(find({ artists: [kamikaze, ana], everyName: true })).resolves.toStrictEqual(['Semillas uno', 'Solo uno']);
        // The first screen also knows it
        expect((await surco.views.one(view)).tracks).toBe(3);
        await write('Kamikaze', { also: [] });
        expect((await surco.views.one(view)).tracks).toBe(1);
    });

    it('should join whoever they already were, and let one go', async () => {
        for (const name of ['Uno', 'Dos', 'Tres', 'Cuatro']) {
            await publish(`De ${name}`, name);
        }

        await write('Uno', { also: ['Dos'] });
        await write('Tres', { also: ['Cuatro'] });
        expect(named((await write('Uno', { also: ['Dos', 'Tres'] })).also)).toStrictEqual(['Cuatro', 'Dos', 'Tres']);
        expect(named((await write('Uno', { also: ['Dos', 'Cuatro'] })).also)).toStrictEqual(['Cuatro', 'Dos']);
        expect((await write('Uno', { also: [] })).also).toStrictEqual([]);
        expect(named((await surco.names.one(await artist('Dos'))).also)).toStrictEqual(['Cuatro']);

        // Whoever is changed for another one stays with the others
        await write('Uno', { also: ['Dos'] });
        await write('Uno', { also: ['Tres'] });
        expect(named((await surco.names.one(await artist('Dos'))).also)).toStrictEqual(['Cuatro']);
        expect(named((await surco.names.one(await artist('Uno'))).also)).toStrictEqual(['Tres']);
    });

    it('should know the other ways to write a name', async () => {
        await publish('Solo', 'Kamikaze');
        await expect(write('Kamikaze', { names: ['Kami', ' KAMI ', 'Kamikaze', 'Kami CPV'] })).resolves.toMatchObject({
            names: ['KAMI', 'Kami CPV'],
        });
        await publish('Jazz', 'Kase.O', ['Kami']);

        const found = await surco.songs.search('kami jazz');
        expect(titles(found.songs)).toStrictEqual(['Jazz uno']);
        expect(found.songs[0].artists).toMatchObject([{ name: 'Kase.O' }, { name: 'Kamikaze' }]);
        expect(titles((await surco.songs.search('kami cpv')).albums)).toStrictEqual(['Solo']);
        await expect(surco.artists.one(await artist('Kamikaze'))).resolves.toMatchObject({ names: ['KAMI', 'Kami CPV'], tracks: 2 });
        await expect(surco.catalog.vocabulary()).resolves.toMatchObject({
            artists: ['Kamikaze', 'Kase.O'],
            aliases: [
                { name: 'KAMI', artist: 'Kamikaze' },
                { name: 'Kami CPV', artist: 'Kamikaze' },
            ],
        });

        await expect(write('Kase.O', { names: ['Kami'] })).rejects.toMatchObject({ code: 'NAME_IN_USE' });
        await write('Kamikaze', { names: [] });
        await expect(write('Kase.O', { names: ['Kami'] })).resolves.toMatchObject({ names: ['Kami'] });
    });

    it('should make one of two artists, with everything that they had', async () => {
        const { id: solo } = await publish('Solo', 'Kamikaze', [], { released: '2001' });
        const { id: same, song } = await publish('Solo', 'Kami', ['Kamikaze'], { released: '2005' });
        const { id: guest } = await publish('Jazz', 'Kase.O', ['Kami']);
        await publish('Grandes', 'CPV');
        await publish('Semillas', 'Kiki Sound');
        await write('Kami', { also: ['Kiki Sound'], groups: ['CPV'], names: ['Kami K'] });
        const [kami, kamikaze, kase] = [await artist('Kami'), await artist('Kamikaze'), await artist('Kase.O')];
        await surco.views.setPhoto(ADA, kami, { small: WEBP, large: WEBP });
        const view = await surco.views.create(ADA, { name: 'Kami', filter: { artists: [kami, kase] } });
        const list = await surco.lists.create(ADA, { name: 'Suya', filter: { artists: [kami] } });

        await expect(write('Kamikaze', { names: ['Kami'] })).rejects.toMatchObject({ code: 'ARTIST_EXISTS' });
        await expect(write('Kamikaze', { names: ['Kami'], join: true })).resolves.toMatchObject({
            names: ['Kami', 'Kami K'],
            also: [{ name: 'Kiki Sound' }],
            groups: [{ name: 'CPV' }],
        });

        const now = await surco.artists.one(kamikaze);
        expect(now.records.map(({ id }) => id)).toStrictEqual([same, solo]);
        expect(now.appearsOn.map(({ id }) => id)).toStrictEqual([guest]);
        expect(now.photoId).toBeDefined();
        // Whoever kept its address arrives
        await expect(surco.artists.one(kami)).resolves.toMatchObject({ id: kamikaze });
        expect((await surco.music.album(same)).songs[0].artists).toStrictEqual([{ id: kamikaze, name: 'Kamikaze' }]);
        expect(surco.vitral.tagsOf(song)).toContain('album:Solo (2005)');
        expect(surco.vitral.tagsOf(song)).toContain('album-artist:Kamikaze');
        expect(surco.vitral.tagsOf(song)).not.toContain('artist:Kami');
        expect(titles((await surco.songs.songs({ artists: [kamikaze] }, 'title')).songs)).toHaveLength(3);
        expect((await surco.views.one(view)).tracks).toBe(1);
        expect((await surco.lists.one(ADA, list.id)).songs).toHaveLength(3);
        expect((await surco.catalog.vocabulary()).artists).not.toContain('Kami');

        // What is left of it goes away, with its folder, and its name stays
        await surco.check.clean();
        expect(Object.keys(surco.vitral.tree())).not.toContain('Catálogo/Kami');
        expect(Object.keys(surco.vitral.tree())).toContain('Catálogo/Kamikaze/Solo (2005)');
        await expect(surco.artists.one(kami)).resolves.toMatchObject({ name: 'Kamikaze' });
        await expect(artist('Kami')).rejects.toThrow();
    });

    it('should not lose a record when Vitral is down while two become one', async () => {
        await publish('Solo', 'Kamikaze');
        const { id } = await publish('Otro', 'Kami');
        const view = await surco.views.create(ADA, { name: 'Suyo', filter: { artists: [await artist('Kami')] } });
        surco.vitral.fail(/(PATCH|POST) /, { status: 500, body: {} }, 2);
        await write('Kamikaze', { names: ['Kami'], join: true });
        expect((await surco.catalog.album(id)).pending).toBe(true);

        // Its record is still in the folder of before
        await surco.check.clean();
        await expect(surco.music.album(id)).resolves.toMatchObject({ artist: { name: 'Kamikaze' } });
        await database.query('update albums set next_attempt_at = now()');
        await surco.sync.retry();
        await surco.views.refresh();
        await surco.check.clean();
        expect(Object.keys(surco.vitral.tree())).toContain('Catálogo/Kamikaze/Otro');
        expect(Object.keys(surco.vitral.tree())).not.toContain('Catálogo/Kami');
        expect((await surco.views.one(view)).tracks).toBe(2);
    });

    it('should write what the songs say about who is who', async () => {
        await publish('Semillas', 'Kiki Sound');
        const aliases = [
            { artist: 'Kami', other: 'Kiki Sound' },
            { artist: 'Kami', other: 'Kamikaze' },
            { artist: 'Kami', other: 'kami' },
            { artist: 'Nobody', other: 'Kami' },
        ];
        const { id } = await publish('Fiesta', 'Kami', [], { aliases });

        const kami = await artist('Kami');
        await expect(surco.names.one(kami)).resolves.toMatchObject({
            names: [],
            also: [{ name: 'Kamikaze' }, { name: 'Kiki Sound' }],
        });
        await surco.albums.update(ADA, id, { aliases: [{ artist: 'Kami', other: 'El Kami' }] });
        await expect(surco.names.one(kami)).resolves.toMatchObject({
            also: [{ name: 'El Kami' }, { name: 'Kamikaze' }, { name: 'Kiki Sound' }],
        });

        // It had no music: what comes later is signed by it, and not by the other
        expect((await surco.artists.one(kami)).also.map(({ name }) => name)).toStrictEqual(['Kiki Sound']);
        const { id: later } = await publish('Primero', 'Kamikaze');
        await expect(surco.music.album(later)).resolves.toMatchObject({
            artist: { name: 'Kamikaze' },
            songs: [{ artists: [{ name: 'Kamikaze' }] }],
        });
        expect(named((await surco.artists.one(kami)).also)).toStrictEqual(['Kamikaze', 'Kiki Sound']);
    });

    it('should remember who somebody was while it has no music', async () => {
        const { id } = await publish('Semillas', 'Kiki Sound');
        const { id: other } = await publish('Nada', 'Nadie');
        await publish('Solo', 'Kamikaze');
        await publish('Grandes', 'CPV');
        await write('Kiki Sound', { also: ['Kamikaze'], groups: ['CPV'], names: ['Kiki'] });
        await database.query('delete from albums where id = any($1::uuid[])', [[id, other]]);
        await surco.check.clean();
        await expect(artist('Nadie')).rejects.toThrow();

        await publish('Semillas', 'Kiki');
        await expect(surco.artists.one(await artist('Kiki Sound'))).resolves.toMatchObject({
            ...{ names: ['Kiki'], also: [{ name: 'Kamikaze' }], groups: [{ name: 'CPV' }] },
        });
    });

    it('should make one of two artists although one has no music', async () => {
        await publish('Solo', 'Kamikaze');
        await publish('Fiesta', 'Kami', [], { aliases: [{ artist: 'Kami', other: 'Kiki' }] });

        await expect(write('Kamikaze', { names: ['Kiki'] })).rejects.toMatchObject({ code: 'ARTIST_EXISTS' });
        await expect(write('Kamikaze', { names: ['Kiki'], join: true })).resolves.toMatchObject({ also: [{ name: 'Kami' }] });
        await surco.check.clean();
        await expect(artist('Kiki')).rejects.toThrow();
        await expect(surco.names.one(await artist('Kami'))).resolves.toMatchObject({ also: [{ name: 'Kamikaze' }] });
    });

    it('should not accept somebody that does not exist', async () => {
        await publish('Solo', 'Kamikaze');
        const nothing = { names: [], also: [], groups: [], members: [] };

        await expect(write('Kamikaze', { also: ['Nadie'] })).rejects.toMatchObject({ status: 404 });
        await expect(surco.names.one(ADA)).rejects.toMatchObject({ status: 404 });
        await expect(surco.names.update(ADA, ADA, nothing)).rejects.toMatchObject({ status: 404 });
        // Nobody is in itself
        await expect(write('Kamikaze', { also: ['Kamikaze'], groups: ['Kamikaze'] })).resolves.toMatchObject({
            also: [],
            groups: [],
        });
    });
});
