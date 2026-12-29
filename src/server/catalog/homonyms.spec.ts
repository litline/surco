import { randomUUID } from 'node:crypto';

import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, getDatabase } from '@mocks/database.mock';

import { ArtistRef } from '../../package';

import { ArtistTagService } from './services/artist-tag.service';

describe('Artists with the same name', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const UK = { name: 'Nirvana', detail: 'Reino Unido' };
    const save = async (title: string, artist: ArtistRef, guests: ArtistRef[] = [], more = {}) => {
        const song = surco.song(await surco.upload(`${title}.flac`), `${title} uno`, { artists: [artist, ...guests] });
        const id = await surco.albums.create(ADA, { title, artist, type: 'album', songs: [song], ...more });

        return { id, song: song.id };
    };
    const publish = async (...record: Parameters<typeof save>) => {
        const saved = await save(...record);
        await surco.albums.setState(ADA, saved.id, 'published');

        return saved;
    };
    const ownerOf = async (id: string) => (await surco.catalog.album(id)).artist;
    const titles = (all: { title: string }[]) => all.map(({ title }) => title).sort();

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

    it('should live together, here and in Vitral', async () => {
        const one = await publish('Nevermind', 'Nirvana');
        const other = await publish('Nevermind', UK);
        const [us, uk] = [await ownerOf(one.id), await ownerOf(other.id)];

        expect(us).toStrictEqual({ id: us.id, name: 'Nirvana' });
        expect(uk).toStrictEqual({ id: uk.id, ...UK });
        expect(surco.vitral.tagsOf(other.song, true)).toContain(`artist:${uk.id}-Nirvana`);
        expect(surco.vitral.tree(true)).toMatchObject({
            [`Catálogo/Nirvana ~${us.id.slice(0, 6)}/Nevermind`]: ['Nevermind uno'],
            [`Catálogo/Nirvana ~${uk.id.slice(0, 6)}/Nevermind`]: ['Nevermind uno'],
        });
        expect((await surco.artists.one(us.id)).records.map(({ id }) => id)).toStrictEqual([one.id]);
        await expect(surco.artists.one(uk.id)).resolves.toMatchObject({ detail: 'Reino Unido', records: [{ id: other.id }] });
        expect((await surco.songs.songs({ artists: [uk.id] })).songs.map(({ id }) => id)).toStrictEqual([other.song]);
        expect((await surco.songs.search('nirvana')).artists).toHaveLength(2);
        expect((await surco.songs.artistsLike('reino')).map(({ id }) => id)).toStrictEqual([uk.id]);
    });

    it('should be only one more, however many times it is said', async () => {
        await publish('Nevermind', 'Nirvana');
        const first = await save('Simon', UK, [], {});
        const second = await save('Rainbow', { name: 'nirvana', detail: 'REINO UNIDO' });
        // Written as it is shown, it is not any other
        const third = await save('Local', 'Nirvana (Reino Unido)');
        const { id } = await ownerOf(first.id);

        expect((await ownerOf(second.id)).id).toBe(id);
        expect((await ownerOf(third.id)).id).toBe(id);
        expect((await surco.catalog.album(third.id)).unsure).toStrictEqual([]);
        await expect(surco.catalog.vocabulary()).resolves.toMatchObject({
            artists: ['Nirvana', 'Nirvana (Reino Unido)'],
            people: [{ albums: 1 }, { id, albums: 3, songs: 3 }],
        });
    });

    it('should not be published until somebody says which one it is, when only its name is known', async () => {
        await publish('Nevermind', 'Nirvana');
        await publish('Bleach', 'Nirvana');
        const { id: uk } = await ownerOf((await publish('Simon', UK, ['Patrick'])).id);

        // Who has more songs, and with company, who has played with them
        const alone = await save('Rarezas', 'Nirvana');
        const guest = await save('Fiesta', 'Patrick', ['Nirvana']);
        const us = await ownerOf(alone.id);
        expect(us.id).not.toBe(uk);
        await expect(surco.catalog.album(alone.id)).resolves.toMatchObject({ unsure: [us.id] });
        const doubt = await surco.catalog.album(guest.id);
        expect(doubt.unsure).toStrictEqual([uk]);
        expect(doubt.songs[0].artists).toMatchObject([{ name: 'Patrick' }, { id: uk, detail: 'Reino Unido' }]);
        // What is not clear says nothing of who it could be
        expect((await surco.catalog.vocabulary()).people.map(({ albums, songs }) => [albums, songs])).toStrictEqual([
            ...[[2, 2], [1, 1], [1, 2]],
        ]);
        await expect(surco.albums.setState(ADA, alone.id, 'published')).rejects.toMatchObject({ code: 'ARTIST_UNSURE' });

        // Saving it again as before says nothing new
        await surco.albums.update(ADA, alone.id, { artist: 'Nirvana' });
        expect((await surco.catalog.album(alone.id)).unsure).toStrictEqual([us.id]);
        await surco.albums.update(ADA, alone.id, { artist: { id: us.id } });
        expect((await surco.catalog.album(alone.id)).unsure).toStrictEqual([]);
        await surco.albums.setState(ADA, alone.id, 'published');

        // And it can be another one
        await surco.albums.update(ADA, guest.id, {
            songs: [surco.song(guest.song, 'Fiesta uno', { artists: ['Patrick', { id: us.id }] })],
        });
        expect((await surco.catalog.album(guest.id)).unsure).toStrictEqual([]);
    });

    it('should mean the one of the record, once it is known', async () => {
        await publish('Nevermind', 'Nirvana');
        const id = (await publish('Simon', UK)).id;
        const uk = await ownerOf(id);
        // An old screen only knows names
        await surco.albums.update(ADA, id, { artist: 'Nirvana', title: 'Simon Simopath' });
        await expect(surco.catalog.album(id)).resolves.toMatchObject({ artist: { id: uk.id }, unsure: [] });
        const song = surco.song(await surco.upload('mixed.flac'), 'Uno', { artists: ['Nirvana'] });
        const mixed = await surco.albums.create(ADA, { title: 'Mixed', artist: { id: uk.id }, type: 'ep', songs: [song] });
        await expect(surco.catalog.album(mixed)).resolves.toMatchObject({ unsure: [], songs: [{ artists: [{ id: uk.id }] }] });
        await expect(save('Nada', { id: randomUUID() })).rejects.toMatchObject({ status: 404 });
    });

    it('should tell apart the records of two that were together', async () => {
        const nevermind = await publish('Nevermind', 'Nirvana', [], { released: '1991' });
        const simon = await publish('Simon', 'Nirvana', ['Patrick'], { released: '1967' });
        const guest = await publish('Fiesta', 'Patrick', ['Nirvana']);
        const us = await ownerOf(nevermind.id);
        const { records } = await surco.names.one(us.id);
        expect(records).toMatchObject([
            { title: 'Simon', own: true, released: '1967' },
            { title: 'Nevermind', own: true },
            { title: 'Fiesta', own: false, artist: 'Patrick' },
        ]);

        const uk = await surco.names.split(ADA, us.id, { to: UK, albums: [simon.id, guest.id] });
        await expect(surco.names.one(uk)).resolves.toMatchObject({ ...UK, records: [{ title: 'Simon' }, { title: 'Fiesta' }] });
        const [mine, its] = [await surco.artists.one(us.id), await surco.artists.one(uk)];
        expect([titles(mine.records), titles(mine.appearsOn)]).toStrictEqual([['Nevermind'], []]);
        expect([titles(its.records), titles(its.appearsOn)]).toStrictEqual([['Simon'], ['Fiesta']]);
        expect(surco.vitral.tagsOf(guest.song, true)).toContain(`artist:${uk}-Nirvana`);
        expect(surco.vitral.tagsOf(guest.song, true)).not.toContain(`artist:${us.id}-Nirvana`);

        // What was chosen badly goes back
        await surco.names.split(ADA, uk, { to: { id: us.id }, albums: [guest.id] });
        expect(titles((await surco.artists.one(us.id)).appearsOn)).toStrictEqual(['Fiesta']);

        await expect(surco.names.split(ADA, us.id, { to: { id: us.id }, albums: [nevermind.id] })).rejects.toMatchObject({
            code: 'SAME_ARTIST',
        });
        await expect(surco.names.split(ADA, us.id, { to: { id: uk }, albums: [simon.id] })).rejects.toMatchObject({ status: 404 });
        await expect(surco.names.split(ADA, ADA, { to: UK, albums: [simon.id] })).rejects.toMatchObject({ status: 404 });
    });

    it('should become one again, and what tells them apart can change', async () => {
        const { id: us } = await ownerOf((await publish('Nevermind', 'Nirvana')).id);
        const { id: uk } = await ownerOf((await publish('Simon', UK)).id);
        const nothing = { names: [], also: [], groups: [], members: [] };

        await expect(surco.names.update(ADA, uk, { ...nothing, detail: '' })).rejects.toMatchObject({ code: 'DETAIL_IN_USE' });
        await surco.names.update(ADA, us, { ...nothing, detail: ' Seattle ' });
        await surco.names.update(ADA, uk, { ...nothing, detail: 'Londres', also: [{ id: us }] });
        expect((await surco.catalog.vocabulary()).artists).toStrictEqual(['Nirvana (Londres)', 'Nirvana (Seattle)']);
        await expect(surco.names.one(uk)).resolves.toMatchObject({ also: [{ id: us, detail: 'Seattle' }] });

        // Only its name is not enough
        const { id: other } = await ownerOf((await publish('Solo', 'Kurt')).id);
        await expect(surco.names.update(ADA, other, { ...nothing, groups: ['Nirvana'] })).rejects.toMatchObject({
            code: 'ARTIST_UNSURE',
        });
        await expect(surco.names.update(ADA, other, { ...nothing, names: ['Nirvana'], join: true })).rejects.toMatchObject({
            code: 'ARTIST_UNSURE',
        });

        const names = ['Nirvana (Londres)'];
        await expect(surco.names.update(ADA, us, { ...nothing, names })).rejects.toMatchObject({ code: 'ARTIST_EXISTS' });
        await surco.names.update(ADA, us, { ...nothing, names, join: true });
        await expect(surco.names.one(us)).resolves.toMatchObject({ names: [], records: [{}, {}] });
        await expect(surco.artists.one(uk)).resolves.toMatchObject({ id: us });
        await surco.check.clean();
        await expect(surco.artists.one(uk)).resolves.toMatchObject({ id: us });
    });

    it('should let be somebody who is called as another one signs', async () => {
        const { id: kami } = await ownerOf((await publish('Solo', 'Kamikaze')).id);
        await surco.names.update(ADA, kami, { names: ['Kami'], also: [], groups: [], members: [] });
        const { id: other } = await ownerOf((await save('Otro', { name: 'Kami', detail: 'Chile' })).id);

        expect(other).not.toBe(kami);
        // Now it can be both
        const { id } = await save('Duda', 'Kami');
        expect((await surco.catalog.album(id)).unsure).toHaveLength(1);
        const { people } = await surco.catalog.vocabulary();
        expect(people.map((one) => 'with' in one)).toStrictEqual([false, false]);
        // Nobody links who is not clear
        await surco.albums.update(ADA, (await save('Fiesta', 'Morodo')).id, { aliases: [{ artist: 'Morodo', other: 'Kami' }] });
        expect((await surco.names.one(kami)).also).toStrictEqual([]);
    });

    describe('The tags of before', () => {
        /** As they were written when the name was enough */
        const goBack = async () => {
            for (const tag of surco.vitral.tags.values()) {
                tag.name = tag.name.replace(/^((?:album-)?artist:)[0-9a-f-]{36}-/, '$1');
            }

            await database.query('update artists set tagged = false');
            surco.vitral.service['tagMemory'] = undefined;

            return new ArtistTagService(database, surco.vitral.service);
        };

        it('should only change how they are called', async () => {
            const { id, song } = await publish('El patio', 'Triana', ['Lole']);
            const { id: triana } = await ownerOf(id);
            const before = surco.vitral.files.get(song)!.tagIds;
            const tags = await goBack();
            expect(surco.vitral.tagsOf(song, true)).toContain('album-artist:Triana');
            surco.vitral.requests.splice(0);

            await Promise.all([tags.settle(), tags.settle()]);
            expect(surco.vitral.tagsOf(song, true)).toContain(`album-artist:${triana}-Triana`);
            expect(surco.vitral.files.get(song)!.tagIds).toStrictEqual(before);
            // Two of Triana, and the one of who only plays
            expect(surco.vitral.requests.filter(({ method }) => method === 'PATCH')).toHaveLength(3);
            expect((await surco.artists.one(triana)).tracks).toBe(1);

            surco.vitral.requests.splice(0);
            await new ArtistTagService(database, surco.vitral.service).settle();
            expect(surco.vitral.requests).toHaveLength(0);
        });

        it('should go on where it was when Vitral comes back', async () => {
            const { song } = await publish('El patio', 'Triana', ['Lole']);
            const tags = await goBack();
            surco.vitral.fail(/PATCH \/api\/tags/, { status: 500, body: {} });

            await expect(tags.settle()).rejects.toThrow();
            await tags.settle();
            expect(surco.vitral.tagsOf(song, true).filter((name) => /artist:(Triana|Lole)/.test(name))).toStrictEqual([]);
        });
    });
});
