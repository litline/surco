import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, BOB, getDatabase } from '@mocks/database.mock';

import { searchWords } from './functions/search-words.function';
import { toFilter } from '../../music/to-filter.function';

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]).toString('base64');

describe('What listeners find', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const titles = (songs: { title: string }[]) => songs.map(({ title }) => title);
    const artist = async (name: string) =>
        (await database.query<{ id: string }>('select id from artists where name = $1', [name]))[0].id;
    /** A record that listeners see. Each song, with who plays in it */
    const publish = async (title: string, by: string, songs: Record<string, string[]>, changes = {}, more = {}) => {
        const written = [];

        for (const [index, [name, artists]] of Object.entries(songs).entries()) {
            const id = await surco.upload(`${title} ${name}.flac`);
            written.push(surco.song(id, name, { artists, track: index + 1, ...changes }));
        }

        const id = await surco.albums.create(ADA, { title, artist: by, type: 'album', songs: written, ...more });
        await surco.albums.setState(ADA, id, 'published');

        return { id, ids: written.map((song) => song.id) };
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

    it('should have a page for each artist, also for the guests', async () => {
        const first = await publish('Uno', 'Ana', { Sola: ['Ana'], Juntas: ['Ana', 'Berta'] }, {}, { released: '1990' });
        const second = await publish('Dos', 'Ana', { Otra: ['Ana'] }, {}, { released: '2001-05' });
        await publish('Suyo', 'Berta', { Cosas: ['Berta'], Tres: ['Ana', 'Berta', 'Carla'] });
        // Nobody sees who only is in a draft
        await surco.record(['Nada'], { title: 'Borrador', artist: 'Dora' });

        const all = await surco.artists.all();
        expect(all).toMatchObject([
            { name: 'Ana', albums: 2, tracks: 4 },
            { name: 'Berta', albums: 1, tracks: 3 },
            { name: 'Carla', albums: 0, tracks: 1 },
        ]);

        const ana = await surco.artists.one(all[0].id);
        expect(ana.records.map(({ id }) => id)).toStrictEqual([second.id, first.id]);
        expect(titles(ana.appearsOn)).toStrictEqual(['Suyo']);
        expect(ana.with.map(({ name }) => name)).toStrictEqual(['Berta', 'Carla']);

        await expect(surco.artists.one(await artist('Dora'))).rejects.toMatchObject({ status: 404 });
        await surco.views.setPhoto(ADA, all[2].id, { small: WEBP, large: WEBP });
        const { photoId } = await surco.artists.one(all[2].id);
        await expect(surco.music.cover(photoId!, 'small', false)).resolves.toHaveLength(12);
        await expect(surco.views.setPhoto(ADA, BOB, { small: WEBP, large: WEBP })).rejects.toMatchObject({ status: 404 });
        // It is in use
        await surco.check.clean();
        await expect(surco.music.cover(photoId!, 'large', false)).resolves.toHaveLength(12);
    });

    it('should give every song that two artists share, and none that is not published', async () => {
        await publish('Uno', 'Ana', { Sola: ['Ana'], Juntas: ['Ana', 'Berta'] });
        await publish('Suyo', 'Berta', { Cosas: ['Berta'], Tres: ['Ana', 'Berta', 'Carla'], Prestada: ['Ana'] });
        await surco.record(['Secreta'], { title: 'Borrador', artist: 'Ana' });
        const [ana, berta, carla] = await Promise.all(['Ana', 'Berta', 'Carla'].map(artist));
        const shared = await surco.songs.songs({ artists: [ana, berta] }, 'title');

        // The one that is in the record of the other is also of both
        expect(titles(shared.songs)).toStrictEqual(['Juntas', 'Prestada', 'Tres']);
        expect(shared.more).toBe(false);
        await expect(surco.songs.songs({ artists: [berta, ana] }, 'title')).resolves.toStrictEqual(shared);
        await expect(surco.songs.songs({ artists: [ana, berta, carla] })).resolves.toMatchObject({
            songs: [{ title: 'Tres', album: { title: 'Suyo' } }],
        });
        await expect(surco.songs.songs({ artists: [ana, ADA] })).resolves.toStrictEqual({ songs: [], more: false });
    });

    it('should filter by what is written on the songs', async () => {
        await publish('Viejo', 'Ana', { A: ['Ana'] }, { genres: ['Pop'], year: 1965 });
        await publish('Vivo', 'Ana', { B: ['Ana'] }, { genres: ['Pop'], year: 1968, tags: ['directo'] });
        await publish('Nuevo', 'Ana', { C: ['Ana'] }, { genres: ['Rock'], year: 2020, moods: ['noche'] }, { type: 'ep' });
        const find = async (...filter: Parameters<typeof surco.songs.songs>) =>
            titles((await surco.songs.songs(...filter)).songs);

        await expect(surco.songs.filters()).resolves.toMatchObject({
            artists: [{ name: 'Ana' }],
            types: ['album', 'ep'],
            genres: ['Pop', 'Rock'],
            decades: [1960, 2020],
            moods: ['noche'],
            tags: ['directo'],
        });
        // Without a filter there is nothing to ask Vitral
        surco.vitral.requests.length = 0;
        await expect(find({}, 'title')).resolves.toStrictEqual(['A', 'B', 'C']);
        expect(surco.vitral.requests).toStrictEqual([]);
        await expect(find({ genres: ['pop'], decades: [1960] }, 'title')).resolves.toStrictEqual(['A', 'B']);
        await expect(find({ decades: [1960], without: ['directo'] })).resolves.toStrictEqual(['A']);
        await expect(find({ genres: ['Pop', 'Rock'] }, 'title')).resolves.toStrictEqual(['A', 'B', 'C']);
        await expect(find({ types: ['ep'], moods: ['noche'] })).resolves.toStrictEqual(['C']);
        await expect(find({ genres: ['Jazz'] })).resolves.toStrictEqual([]);
        await expect(find({ genres: ['Pop'], moods: ['noche'] })).resolves.toStrictEqual([]);
    });

    it('should give the songs by parts, and say how many there are', async () => {
        await publish('Viejo', 'Ana', { A: ['Ana'], B: ['Ana'], C: ['Ana'] });
        const part = async (limit: number, offset?: number) => {
            const { songs, ...rest } = await surco.songs.songs({}, 'title', { limit, offset });

            return { titles: titles(songs), ...rest };
        };

        await expect(part(2)).resolves.toStrictEqual({ titles: ['A', 'B'], total: 3, more: false });
        await expect(part(2, 2)).resolves.toStrictEqual({ titles: ['C'], total: 3, more: false });
        await expect(part(2, 4)).resolves.toStrictEqual({ titles: [], total: 3, more: false });
        await expect(surco.songs.songs({}, 'title')).resolves.not.toHaveProperty('total');
    });

    it('should find the artists to filter by, as they are written', async () => {
        await publish('Uno', 'Ángela', { A: ['Ángela', 'Los Ángeles'] });
        await publish('Dos', 'Berta', { B: ['Berta'] });
        const names = (artists: { name: string }[]) => artists.map(({ name }) => name);
        const [berta] = await surco.songs.artistsLike('bert');

        expect(berta.name).toBe('Berta');
        expect(names(await surco.songs.artistsLike('ANGEL'))).toStrictEqual(['Ángela', 'Los Ángeles']);
        expect(names(await surco.songs.artistsLike(''))).toHaveLength(3);
        await expect(surco.songs.artistsLike('nadie')).resolves.toStrictEqual([]);
        expect(names(await surco.songs.artistsOf([berta.id, ADA]))).toStrictEqual(['Berta']);
    });

    it('should find without capitals nor accents', async () => {
        await publish('El patio', 'Triana', { 'Luminosa mañana': ['Triana'], 'Todo es de color': ['Triana'] });
        await publish('Canción', 'Ana', { '100%': ['Ana'], 'Sé de un lugar': ['Ana', 'Triana'] });
        const find = async (text: string) => {
            const { artists, albums, songs } = await surco.songs.search(text);

            return [artists.map(({ name }) => name), titles(albums), titles(songs)];
        };

        await expect(find('TRIANA')).resolves.toStrictEqual([['Triana'], ['El patio'], []]);
        await expect(find('manana patio')).resolves.toStrictEqual([[], [], ['Luminosa mañana']]);
        await expect(find('cancion')).resolves.toStrictEqual([[], ['Canción'], []]);
        await expect(find('triana sé')).resolves.toStrictEqual([[], [], ['Sé de un lugar']]);
        await expect(find('0%')).resolves.toStrictEqual([[], [], ['100%']]);
        await expect(find('_')).resolves.toStrictEqual([[], [], []]);
        await expect(find('  ')).resolves.toStrictEqual([[], [], []]);
        expect(searchWords('Más  de_uno')).toStrictEqual(['%mas%', '%de\\_uno%']);
    });

    it('should let listen only to what is published, and to who asked for it', async () => {
        const { id: album, ids } = await publish('Uno', 'Ana', { Una: ['Ana'], Dos: ['Ana'] });
        const draft = await surco.record(['Secreta'], { title: 'Borrador', artist: 'Ana' });

        await expect(surco.listen.download(BOB, ids[0])).resolves.toStrictEqual({
            size: 'Uno Una.flac'.length,
            type: '',
            partSize: 65_536,
            token: `for ${ids[0]}`,
            devices: 0,
            expiresAt: 'later',
        });
        expect(surco.vitral.requests.find(({ path }) => path.endsWith('/download'))!.person).toBe(BOB);
        await expect(surco.listen.download(BOB, draft.ids[0])).rejects.toMatchObject({ status: 404 });

        await surco.albums.withdrawTrack(ADA, ids[1], true);
        await expect(surco.listen.download(BOB, ids[1])).rejects.toMatchObject({ status: 404 });
        await expect(surco.listen.play(BOB, ids[1])).rejects.toMatchObject({ status: 404 });

        // Somebody has touched it in Vitral, and here it is not known yet
        surco.vitral.files.get(ids[0])!.tagIds = [];
        await expect(surco.listen.download(BOB, ids[0])).rejects.toMatchObject({ status: 404 });
        await surco.albums.setState(ADA, album, 'withdrawn');
        await expect(surco.listen.play(BOB, ids[0])).rejects.toMatchObject({ status: 404 });
    });

    it('should say which songs can still be listened to', async () => {
        const { ids } = await publish('Uno', 'Ana', { Una: ['Ana'], Dos: ['Ana'] });
        const draft = await surco.record(['Secreta'], { title: 'Borrador', artist: 'Ana' });
        const all = [...ids, ...draft.ids, ADA];

        await expect(surco.songs.available(all)).resolves.toHaveLength(2);
        await surco.albums.withdrawTrack(ADA, ids[1], true);
        await expect(surco.songs.available(all)).resolves.toStrictEqual([
            expect.objectContaining({ id: ids[0], title: 'Una', album: expect.objectContaining({ title: 'Uno' }) }),
        ]);
    });

    it('should remember what each one has listened to', async () => {
        const one = await publish('Uno', 'Ana', { A: ['Ana'], B: ['Ana'] });
        const two = await publish('Dos', 'Ana', { C: ['Ana'] });

        await surco.listen.play(ADA, two.ids[0]);
        await surco.listen.play(ADA, one.ids[1]);
        await surco.listen.play(ADA, one.ids[1]);
        await surco.listen.play(BOB, two.ids[0]);

        const home = await surco.music.home(ADA);
        expect(titles(home.recent)).toStrictEqual(['Uno', 'Dos']);
        expect(titles(home.latest)).toStrictEqual(['Dos', 'Uno']);
        expect(titles((await surco.music.home(BOB)).recent)).toStrictEqual(['Dos']);
        const most = await surco.songs.songs({}, 'plays');
        expect(titles(most.songs).slice(2)).toStrictEqual(['A']);

        await surco.albums.setState(ADA, one.id, 'withdrawn');
        expect(titles((await surco.music.home(ADA)).recent)).toStrictEqual(['Dos']);
    });

    it('should keep the views of the first screen as folders that fill by themselves', async () => {
        await publish('Viejo', 'Ana', { A: ['Ana'] }, { genres: ['Pop'], year: 1965 });
        const pop = await surco.views.create(ADA, {
            name: ' Pop de los 60 ',
            text: 'Lo bueno',
            filter: { genres: ['Pop'], decades: [1960] },
            order: 'title',
        });
        const night = await surco.views.create(ADA, { name: 'Para la noche', filter: { moods: ['noche'] } });

        expect(surco.vitral.tree()).toMatchObject({ 'Portada/Pop de los 60': ['A'], 'Portada/Para la noche': [] });
        await expect(surco.views.all()).resolves.toMatchObject([
            { id: pop, name: 'Pop de los 60', text: 'Lo bueno', tracks: 1, order: 'title' },
            { id: night, tracks: 0, order: 'published' },
        ]);
        // Nobody sees an empty one
        await expect(surco.music.home(BOB)).resolves.toMatchObject({ views: [{ id: pop, tracks: 1 }] });

        await publish('Otro', 'Berta', { '0': ['Berta'] }, { genres: ['Pop'], year: 1960, moods: ['noche'] });
        await surco.views.sort([night, pop]);
        await expect(surco.music.home(BOB)).resolves.toMatchObject({ views: [{ id: night }, { id: pop, tracks: 2 }] });
        const { songs, ...view } = await surco.songs.view(pop);
        expect(titles(songs)).toStrictEqual(['0', 'A']);
        expect(view).toStrictEqual({ id: pop, name: 'Pop de los 60', text: 'Lo bueno', tracks: 2, more: false });

        await surco.views.update(ADA, pop, { name: 'Pop', filter: { artists: [await artist('Ana')] } });
        await surco.views.setCover(ADA, pop, { small: WEBP, large: WEBP });
        expect(surco.vitral.tree()).toMatchObject({ 'Portada/Pop': ['A'] });
        const [, { coverId }] = await surco.views.all();
        await expect(surco.music.cover(coverId!, 'small', false)).resolves.toHaveLength(12);

        await surco.views.delete(ADA, pop);
        expect(Object.keys(surco.vitral.tree())).not.toContain('Portada/Pop');
        expect(surco.vitral.files.size).toBe(2);
        await expect(surco.songs.view(pop)).rejects.toMatchObject({ status: 404 });
    });

    it('should not take a view that can not be', async () => {
        const id = await surco.views.create(ADA, { name: 'Pop', filter: { genres: ['Pop'] } });
        const other = await surco.views.create(ADA, { name: 'Rock', filter: { genres: ['Rock'] } });

        await expect(surco.views.create(ADA, { name: 'POP', filter: {} })).rejects.toMatchObject({ code: 'VIEW_EXISTS' });
        await expect(surco.views.update(ADA, other, { name: 'pop' })).rejects.toMatchObject({ status: 409 });
        await expect(surco.views.create(ADA, { name: 'X', filter: { artists: [BOB] } })).rejects.toMatchObject({
            status: 404,
        });
        await expect(surco.views.update(ADA, BOB, { name: 'X' })).rejects.toMatchObject({ status: 404 });
        await expect(surco.views.one(BOB)).rejects.toMatchObject({ status: 404 });
        await expect(surco.views.delete(ADA, BOB)).rejects.toMatchObject({ status: 404 });
        await expect(surco.views.setCover(ADA, BOB, { small: WEBP, large: WEBP })).rejects.toMatchObject({ status: 404 });
        await expect(surco.views.setCover(ADA, id, { small: 'AAAA', large: WEBP })).rejects.toMatchObject({ status: 400 });
    });

    it('should say how much space is left, when Vitral says it', async () => {
        await expect(surco.catalog.all()).resolves.toMatchObject({ space: { limit: 1000, free: 700 } });
        surco.vitral.fail(/quota/, { status: 404 });
        expect(await surco.catalog.all()).not.toHaveProperty('space');
        surco.vitral.fail(/quota/);
        expect(await surco.catalog.all()).not.toHaveProperty('space');
    });

    it('should read the filter of an address', () => {
        expect(toFilter({ genres: 'Pop', decades: ['1960', '1970', '1960'], order: 'title' })).toStrictEqual({
            genres: ['Pop'],
            decades: [1960, 1970],
        });
        expect(toFilter({})).toStrictEqual({});
    });
});
