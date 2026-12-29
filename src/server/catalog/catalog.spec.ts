import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, getDatabase } from '@mocks/database.mock';

import { weekOf } from './functions/week-of.function';

const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')]).toString('base64');

describe('The catalogue', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const publish = (id: string) => surco.albums.setState(ADA, id, 'published');
    const titles = async (id: string) => (await surco.music.album(id)).songs.map(({ title }) => title);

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

    describe('A new record', () => {
        it('should be a draft with its folders and its tags in Vitral', async () => {
            const { id, ids } = await surco.record(['Abre la puerta', 'Luminosa mañana'], { released: '1975' });

            expect(surco.vitral.tagsOf(ids[0])).toStrictEqual([
                'album-artist:Triana',
                'album:El patio',
                'artist:Triana',
                'disc:1',
                'kind:audio',
                'released:1975',
                'track:1',
                'type:album',
            ]);
            expect(surco.vitral.tree()).toStrictEqual({
                Borradores: ['Abre la puerta', 'Luminosa mañana'],
                Carátulas: [],
                Catálogo: [],
                'Catálogo/Triana': [],
                'Catálogo/Triana/El patio': [],
            });
            await expect(surco.catalog.album(id)).resolves.toMatchObject({
                title: 'El patio',
                artist: { name: 'Triana' },
                state: 'draft',
                pending: false,
                tracks: 2,
                arriving: 0,
                songs: [
                    { title: 'Abre la puerta', artists: [{ name: 'Triana' }], track: 1, duration: 60, state: 'draft' },
                    { title: 'Luminosa mañana', track: 2 },
                ],
            });
            await expect(surco.music.albums()).resolves.toStrictEqual([]);
            await expect(surco.music.album(id)).rejects.toMatchObject({ status: 404 });
        });

        it('should keep what is not clear, and say what looks like a mistake', async () => {
            const { id, songs } = await surco.record(['One', 'Two'], { note: ' Is it official? ' });
            const get = async () => (await surco.catalog.all()).albums.find((album) => album.id === id);

            await expect(get()).resolves.toMatchObject({
                note: 'Is it official?',
                warnings: [{ code: 'cover', what: '' }],
            });
            await surco.albums.setCover(ADA, id, { small: WEBP, large: WEBP });
            await surco.albums.update(ADA, id, { songs: [songs[0], { ...songs[1], track: 4 }] });
            await expect(get()).resolves.toMatchObject({
                note: 'Is it official?',
                warnings: [{ code: 'gap', what: '2, 3' }],
            });
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ warnings: [{ code: 'gap' }] });

            // Only who keeps the catalogue reads it
            await publish(id);
            expect(JSON.stringify([await surco.music.album(id), await surco.music.albums()])).not.toContain('official');
            await surco.albums.update(ADA, id, { note: null });
            await expect(get()).resolves.not.toHaveProperty('note');
        });

        it('should wait for the songs that are still arriving', async () => {
            const arriving = await surco.upload('two.flac', false);
            const songs = [surco.song(await surco.upload('one.flac'), 'One'), surco.song(arriving, 'Two', { track: 2 })];
            const id = await surco.albums.create(ADA, { title: 'Half', artist: 'Triana', type: 'ep', songs });

            await expect(surco.catalog.album(id)).resolves.toMatchObject({ arriving: 1, pending: false, tracks: 2 });
            // It can already be asked, and nobody sees half a record
            await publish(id);
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ state: 'draft', wanted: 'published' });
            await expect(surco.music.albums()).resolves.toStrictEqual([]);
            expect(surco.vitral.tagsOf(arriving)).toStrictEqual([]);

            await surco.uploads.complete(arriving);

            expect(surco.vitral.tagsOf(arriving)).toContain('album:Half');
            expect(surco.vitral.files.get(arriving)!.name).toBe('Two');
            await expect(titles(id)).resolves.toStrictEqual(['Two', 'One']);
        });

        it('should not wait for a song that is cancelled, nor publish without one that is lost', async () => {
            const create = async (title: string) => {
                const arriving = await surco.upload(`${title}.flac`, false);
                const songs = [surco.song(await surco.upload(`${title} 1.flac`), 'One'), surco.song(arriving, 'Two')];
                const id = await surco.albums.create(ADA, { title, artist: 'Triana', type: 'ep', songs });
                await publish(id);

                return { id, arriving };
            };
            const [one, other] = [await create('A'), await create('B')];
            await surco.uploads.cancel(one.arriving);
            await expect(titles(one.id)).resolves.toStrictEqual(['One']);

            surco.vitral.files.delete(other.arriving);
            await surco.check.compare();
            const after = await surco.catalog.album(other.id);
            expect(after).toMatchObject({ state: 'draft', missing: 1 });
            expect(after).not.toHaveProperty('wanted');
        });

        it('should recognise the artists and the words that there already are', async () => {
            await surco.record(['One'], { artist: 'Los Planetas', title: 'Super 8' });
            const other = surco.song(await surco.upload('two.flac'), 'Two', {
                artists: ['los  planetas', 'Lole', 'LOLE'],
                genres: ['Indie'],
            });
            const id = await surco.albums.create(ADA, { title: 'B', artist: 'LOS PLANETAS', type: 'ep', songs: [other] });
            const more = surco.song(await surco.upload('three.flac'), 'Three', { genres: ['indie', 'pop'] });
            await surco.albums.create(ADA, { albumId: id, title: '-', artist: '-', type: 'album', songs: [more] });

            await expect(surco.catalog.album(id)).resolves.toMatchObject({
                title: 'B',
                type: 'ep',
                artist: { name: 'Los Planetas' },
                songs: [{ title: 'Three', genres: ['Indie', 'pop'] }, { artists: [{ name: 'Los Planetas' }, { name: 'Lole' }] }],
            });
            await expect(surco.catalog.vocabulary()).resolves.toMatchObject({
                artists: ['Lole', 'Los Planetas', 'Triana'],
                genres: ['Indie', 'pop'],
            });
        });

        it('should tell apart two with the same title', async () => {
            await surco.record(['One'], { title: 'Weezer', artist: 'Weezer', released: '1994' });
            const { id } = await surco.record(['Two'], { title: 'Weezer', artist: 'Weezer', released: '2001' });
            await publish(id);

            expect(surco.vitral.tree()).toMatchObject({
                'Catálogo/Weezer/Weezer': [],
                'Catálogo/Weezer/Weezer (2001)': ['Two'],
            });
            await expect(titles(id)).resolves.toStrictEqual(['Two']);
        });

        it('should refuse what is not a free song', async () => {
            const { songs } = await surco.record(['One']);
            const add = (more: typeof songs) =>
                surco.albums.create(ADA, { title: 'Other', artist: 'Triana', type: 'album', songs: more });

            await expect(add(songs)).rejects.toMatchObject({ code: 'SONG_IN_USE' });
            await expect(add([surco.song(ADA, 'Ghost')])).rejects.toMatchObject({ status: 404 });
            await expect(add([surco.song(await surco.upload('cover.jpg'), 'Cover')])).rejects.toMatchObject({ status: 404 });
            await expect(surco.albums.update(ADA, ADA, { title: 'X' })).rejects.toMatchObject({ status: 404 });
            // Nothing is left halfway
            expect((await surco.catalog.all()).albums).toHaveLength(1);
        });
    });

    describe('What listeners see', () => {
        it('should be the whole record at once, in order, with the week', async () => {
            const { id, ids } = await surco.record(['One', 'Two', 'Three'], { released: '1975', credits: 'Everybody' });
            surco.vitral.requests.length = 0;
            await publish(id);

            const changes = surco.vitral.requests.filter(({ method, path }) => `${method} ${path}` === 'PATCH /api/files');
            expect(changes).toHaveLength(1);
            expect(new Set((changes[0].body as { ids: string[] }).ids)).toStrictEqual(new Set(ids));
            expect(surco.vitral.tagsOf(ids[0])).toEqual(expect.arrayContaining(['published', weekOf(new Date())]));
            expect(surco.vitral.tree()).toMatchObject({ Borradores: [], 'Catálogo/Triana/El patio': ['One', 'Three', 'Two'] });

            await expect(surco.music.albums()).resolves.toMatchObject([
                { id, title: 'El patio', artist: { name: 'Triana' }, released: '1975', tracks: 3 },
            ]);
            await expect(surco.music.album(id)).resolves.toMatchObject({ credits: 'Everybody', tracks: 3 });
            await expect(titles(id)).resolves.toStrictEqual(['One', 'Two', 'Three']);
        });

        it('should not have the songs that are added later until they are published too', async () => {
            const { id } = await surco.record(['One']);
            await publish(id);
            const songs = [surco.song(await surco.upload('bonus.flac'), 'Bonus', { track: 9 })];
            await surco.albums.create(ADA, { albumId: id, title: '-', artist: '-', type: 'album', songs });

            await expect(titles(id)).resolves.toStrictEqual(['One']);
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ state: 'published', unpublished: 1 });

            await publish(id);
            await expect(titles(id)).resolves.toStrictEqual(['One', 'Bonus']);
        });

        it('should keep on being published after a change, with the new names', async () => {
            const { id, songs, ids } = await surco.record(['One', 'Two']);
            await publish(id);
            await surco.albums.update(ADA, id, {
                title: 'El patio (bis)',
                artist: 'Triana y amigos',
                released: '1976',
                songs: [{ ...songs[1], track: 1 }, { ...songs[0], title: 'Uno', track: 2, year: 1974 }],
            });

            await expect(surco.music.album(id)).resolves.toMatchObject({
                title: 'El patio (bis)',
                artist: { name: 'Triana y amigos' },
                songs: [{ title: 'Two' }, { title: 'Uno', year: 1974 }],
            });
            expect(surco.vitral.tagsOf(ids[0])).toEqual(expect.arrayContaining(['decade:1970', 'published', 'track:2']));
            expect(surco.vitral.tagsOf(ids[0])).not.toContain('album:El patio');
            expect(surco.vitral.tree()).toMatchObject({ 'Catálogo/Triana y amigos/El patio (bis)': ['Two', 'Uno'] });
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ state: 'published', unpublished: 0 });
        });

        it('should lose a record, or a song, when it is withdrawn', async () => {
            const { id, ids } = await surco.record(['One', 'Two']);
            await publish(id);
            await surco.albums.withdrawTrack(ADA, ids[0], true);

            await expect(titles(id)).resolves.toStrictEqual(['Two']);
            expect(surco.vitral.tagsOf(ids[0])).not.toContain('published');
            // Publishing the rest again does not bring it back
            await publish(id);
            await expect(titles(id)).resolves.toStrictEqual(['Two']);
            await surco.albums.withdrawTrack(ADA, ids[0], false);
            await expect(titles(id)).resolves.toStrictEqual(['One', 'Two']);

            await surco.albums.setState(ADA, id, 'withdrawn');
            await expect(surco.music.albums()).resolves.toStrictEqual([]);
            await expect(surco.music.album(id)).rejects.toMatchObject({ status: 404 });
            expect(surco.vitral.tree()).toMatchObject({ 'Catálogo/Triana/El patio': [], Borradores: ['One', 'Two'] });
            await expect(surco.albums.withdrawTrack(ADA, ADA, true)).rejects.toMatchObject({ status: 404 });
        });

        it('should hide it at once, although Vitral does not answer', async () => {
            const { id } = await surco.record(['One']);
            await publish(id);
            surco.vitral.fail(/^PATCH/);
            await surco.albums.setState(ADA, id, 'withdrawn');

            await expect(surco.music.albums()).resolves.toStrictEqual([]);
            await expect(surco.music.album(id)).rejects.toMatchObject({ status: 404 });
        });

        it('should be nothing when Vitral does not say that it is published', async () => {
            const { id, ids } = await surco.record(['One']);
            await publish(id);
            surco.vitral.files.get(ids[0])!.tagIds = [];

            await expect(surco.music.album(id)).rejects.toMatchObject({ status: 404 });
        });
    });

    describe('When Vitral fails halfway', () => {
        it('should publish nothing, say why, and end it later without repeating anything', async () => {
            const { id, ids } = await surco.record(['One', 'Two', 'Three']);
            surco.vitral.fail(/^PATCH \/api\/files/, new TypeError('fetch failed'), 1);
            await publish(id);

            await expect(surco.catalog.album(id)).resolves.toMatchObject({
                state: 'draft',
                wanted: 'published',
                pending: true,
                error: 'Vitral does not answer',
            });
            await expect(surco.music.albums()).resolves.toStrictEqual([]);
            expect(surco.logger.warn).toHaveBeenCalledOnce();

            // Its turn has not arrived
            await surco.sync.retry();
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ state: 'draft' });
            await database.query('update albums set next_attempt_at = now()');
            await surco.sync.retry();

            const after = await surco.catalog.album(id);
            expect(after).toMatchObject({ state: 'published', pending: false });
            expect(after).not.toHaveProperty('error');
            await expect(titles(id)).resolves.toStrictEqual(['One', 'Two', 'Three']);
            expect(surco.vitral.tagsOf(ids[2]).filter((tag) => tag.startsWith('album:'))).toStrictEqual(['album:El patio']);
        });

        it('should not leave old tags in a song that was cut in the middle', async () => {
            const { id, songs, ids } = await surco.record(['One', 'Two']);
            surco.vitral.fail(/^PATCH \/api\/files/);
            await surco.albums.update(ADA, id, { songs: [{ ...songs[0], genres: ['Rock'], track: 7 }] });
            await surco.albums.update(ADA, id, { songs: [{ ...songs[0], genres: ['Pop'], track: 8 }] });

            const tags = surco.vitral.tagsOf(ids[0]);
            expect(tags).toEqual(expect.arrayContaining(['genre:Pop', 'track:8']));
            expect(tags).not.toContain('track:7');
            expect(tags).not.toContain('track:1');
        });

        it('should go on with a folder that was created without us hearing about it', async () => {
            surco.vitral.fail(/^PATCH \/api\/files/);
            const { id } = await surco.record(['One']);
            await database.query('update artists set folder_id = null');
            await database.query('update albums set folder_id = null, dirty = dirty + 1, next_attempt_at = now()');
            await surco.sync.retry();
            await publish(id);

            expect(surco.vitral.folders.size).toBe(5);
            await expect(titles(id)).resolves.toStrictEqual(['One']);
        });
    });

    describe('The trash', () => {
        it('should take the whole record, and give it back hidden', async () => {
            const { id, ids } = await surco.record(['One', 'Two', 'Three']);
            await publish(id);
            const gone = ids[2];
            await surco.files.trash(ADA, gone);
            await expect(titles(id)).resolves.toStrictEqual(['One', 'Two']);
            await expect(surco.catalog.all()).resolves.toMatchObject({ trash: [{ id: gone }] });

            await surco.albums.setState(ADA, id, 'trashed');
            expect([...surco.vitral.files.values()].every(({ trashedAt }) => !!trashedAt)).toBe(true);
            expect(surco.vitral.tree()).not.toHaveProperty('Catálogo/Triana/El patio');
            await expect(surco.music.albums()).resolves.toStrictEqual([]);
            await expect(surco.catalog.all()).resolves.toMatchObject({
                albums: [{ state: 'trashed', tracks: 2, trashedAt: expect.any(String) }],
                trash: [],
            });
            await expect(publish(id)).rejects.toMatchObject({ code: 'WRONG_STATE' });
            await expect(surco.files.restore(ADA, gone)).rejects.toMatchObject({ code: 'IN_TRASH' });

            await surco.albums.setState(ADA, id, 'restored');
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ state: 'withdrawn', tracks: 2 });
            await expect(surco.music.albums()).resolves.toStrictEqual([]);
            await expect(surco.albums.setState(ADA, id, 'restored')).rejects.toMatchObject({ code: 'WRONG_STATE' });

            // What was alone in the trash comes back alone, and hidden
            await surco.files.restore(ADA, gone);
            await surco.files.restore(ADA, gone);
            expect(surco.vitral.tagsOf(gone)).not.toContain('published');
            await publish(id);
            await expect(titles(id)).resolves.toStrictEqual(['One', 'Two', 'Three']);
        });

        it('should forget what was still arriving', async () => {
            const songs = [surco.song(await surco.upload('half.flac', false), 'Half')];
            const id = await surco.albums.create(ADA, { title: 'Half', artist: 'Triana', type: 'ep', songs });
            await surco.albums.setState(ADA, id, 'trashed');

            expect(surco.vitral.files.size).toBe(0);
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ state: 'trashed', tracks: 0 });
        });

        it('should be emptied after a month, with the names that nobody has', async () => {
            const { id } = await surco.record(['One'], { artist: 'Gone', title: 'Gone' });
            await surco.record(['Two']);
            await surco.albums.setState(ADA, id, 'trashed');
            await surco.check.clean();
            expect((await surco.catalog.all()).albums).toHaveLength(2);

            await database.query(`update albums set trashed_at = trashed_at - interval '31 days'`);
            await database.query(`update files set trashed_at = trashed_at - interval '31 days'`);
            await surco.check.clean();

            expect((await surco.catalog.all()).albums).toHaveLength(1);
            expect((await surco.catalog.vocabulary()).artists).toStrictEqual(['Triana']);
            const names = [...surco.vitral.tags.values()].map(({ name }) => name);
            expect(names).not.toContain('album:Gone');
            expect(names).toEqual(expect.arrayContaining(['album:El patio', 'published', 'kind:cover']));
            expect(surco.vitral.tree()).not.toHaveProperty('Catálogo/Gone');
        });
    });

    describe('A cover', () => {
        it('should be seen by listeners only when its record is, and keep the original in Vitral', async () => {
            const { id, ids } = await surco.record(['One']);
            const original = await surco.upload('cover.jpg', false);
            await surco.albums.setCover(ADA, id, { small: WEBP, large: WEBP, fileId: original });
            await surco.uploads.complete(original);
            const { coverId } = await surco.catalog.album(id);

            expect(surco.vitral.tagsOf(original)).toStrictEqual(['album-artist:Triana', 'album:El patio', 'kind:cover']);
            expect(surco.vitral.tree()).toMatchObject({ Carátulas: ['cover.jpg'] });
            await expect(surco.music.cover(coverId!, 'small', true)).resolves.toBeInstanceOf(Buffer);
            await expect(surco.music.cover(coverId!, 'small', false)).rejects.toMatchObject({ status: 404 });
            await publish(id);
            await expect(surco.music.cover(coverId!, 'large', false)).resolves.toHaveLength(12);
            // It is not one of its songs, nor something to put in its place
            await expect(titles(id)).resolves.toStrictEqual(['One']);
            expect((await surco.catalog.all()).loose).toStrictEqual([]);

            await surco.albums.update(ADA, id, { title: 'Otro patio' });
            expect(surco.vitral.tagsOf(original)).toContain('album:Otro patio');

            const other = await surco.upload('other.jpg');
            await surco.albums.setCover(ADA, id, { small: WEBP, large: WEBP, fileId: other });
            await surco.check.clean();
            expect(surco.vitral.files.get(original)!.trashedAt).toBeDefined();
            expect(surco.vitral.files.get(other)!.trashedAt).toBeUndefined();
            await expect(surco.music.cover(coverId!, 'small', true)).rejects.toMatchObject({ status: 404 });
            expect(surco.vitral.files.get(ids[0])!.trashedAt).toBeUndefined();
        });

        it('should be a WebP or a JPEG, with an original that exists', async () => {
            const { id, ids } = await surco.record(['One']);
            const jpeg = Buffer.from('\xff\xd8\xff\xe0', 'latin1').toString('base64');
            await surco.albums.setCover(ADA, id, { small: jpeg, large: jpeg });
            const other = Buffer.from('it is not').toString('base64');

            await expect(surco.albums.setCover(ADA, id, { small: other, large: WEBP })).rejects.toMatchObject({ status: 400 });
            await expect(
                surco.albums.setCover(ADA, id, { small: WEBP, large: WEBP, fileId: ids[0] }),
            ).rejects.toMatchObject({ status: 404 });
        });
    });

    describe('The comparison with Vitral', () => {
        it('should find nothing to do when they are equal', async () => {
            const { id } = await surco.record(['One']);
            await publish(id);
            await surco.check.compare();

            expect(surco.logger.info).not.toHaveBeenCalled();
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ pending: false, state: 'published' });
        });

        it('should offer what is only in Vitral, and mark what is only here', async () => {
            const { id, ids } = await surco.record(['One', 'Two']);
            await publish(id);
            const [, lost] = ids;
            surco.vitral.files.delete(lost);
            const found = await surco.upload('found.flac');
            await database.query('delete from files where id = $1', [found]);
            await surco.check.compare();

            await expect(surco.catalog.album(id)).resolves.toMatchObject({ missing: 1, songs: [{}, { state: 'missing' }] });
            await expect(surco.catalog.all()).resolves.toMatchObject({ loose: [{ id: found, title: 'found.flac' }] });
            await expect(titles(id)).resolves.toStrictEqual(['One']);
            // Once is enough
            vi.mocked(surco.logger.info).mockClear();
            await surco.check.compare();
            expect(surco.logger.info).not.toHaveBeenCalled();
        });

        it('should put back the tags that somebody has changed', async () => {
            const { id, ids } = await surco.record(['One', 'Two']);
            await publish(id);
            const file = surco.vitral.files.get(ids[0])!;
            const before = surco.vitral.tagsOf(ids[0]);
            file.tagIds = [];
            await surco.check.compare();

            expect(surco.vitral.tagsOf(ids[0])).toStrictEqual(before);
            await expect(titles(id)).resolves.toStrictEqual(['One', 'Two']);
        });

        it('should hear about what arrived, or went to the trash, while Surco was not looking', async () => {
            const half = await surco.upload('half.flac', false);
            const { id, ids } = await surco.record(['One', 'Two']);
            surco.vitral.files.get(half)!.done = true;
            surco.vitral.files.get(ids[0])!.trashedAt = 'now';
            await surco.check.compare();

            await expect(surco.catalog.all()).resolves.toMatchObject({
                loose: [{ id: half }],
                trash: [{ id: ids[0] }],
                unfinished: 0,
            });
            await expect(surco.catalog.album(id)).resolves.toMatchObject({ tracks: 1 });

            // Vitral empties its trash, and forgets the uploads that nobody ends
            const never = await surco.upload('never.flac', false);
            surco.vitral.files.delete(ids[0]);
            surco.vitral.files.delete(never);
            await surco.check.compare();
            await expect(database.query('select from files')).resolves.toHaveLength(2);
        });

        it('should forget the weeks of long ago', async () => {
            const { id, ids } = await surco.record(['One']);
            await publish(id);
            const [week] = [...surco.vitral.tags.values()].filter(({ name }) => name.startsWith('week:'));
            await surco.vitral.service.renameTag(week.name, 'week:2020-01');
            await surco.check.clean();

            expect(surco.vitral.tagsOf(ids[0]).join()).not.toContain('week:');
            await surco.check.compare();
            await expect(titles(id)).resolves.toStrictEqual(['One']);
        });
    });

    it('should write who did what', async () => {
        const { id } = await surco.record(['One']);
        await publish(id);

        await expect(database.query('select user_id, action, subject from activity order by id')).resolves.toStrictEqual([
            { user_id: ADA, action: 'created', subject: 'Triana: El patio' },
            { user_id: ADA, action: 'published', subject: 'Triana: El patio' },
        ]);
    });

    it('should show how much the music takes, and what is halfway', async () => {
        await surco.upload('half.flac', false);
        await surco.upload('whole.flac');

        await expect(surco.catalog.all()).resolves.toMatchObject({ used: 10, unfinished: 1 });
    });
});
