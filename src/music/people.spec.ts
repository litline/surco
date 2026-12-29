import { getPeople, PATIO } from '@mocks/api.mock';

import { toCreate, toDraft, toUpdate } from '../ssr/app/catalog/functions/album-form.function';

import { IAlbumDraft } from './album-draft.interface';
import { applyCleaning, NO_CLEANING } from './apply-cleaning.function';
import { chooseArtist } from './choose-artist.function';
import { SAFE_RULES } from './cleaning.interface';
import { People } from './people.class';

describe('Who the artists of a record are', () => {
    const [us, uk, patrick, kamikaze] = getPeople(
        { name: 'Nirvana', songs: 40, genres: ['Grunge'], from: 1989, to: 1994 },
        { name: 'Nirvana', detail: 'Reino Unido', songs: 12, with: ['patrick'] },
        'Patrick',
        { name: 'Kamikaze', names: ['Kami'] },
    );
    const people = new People([us, uk, patrick, kamikaze]);
    const album = (artist: string, guests: string[] = [], more: Partial<IAlbumDraft> = {}): IAlbumDraft => ({
        ...{ title: 'Uno', artist, type: 'album', released: '', license: '', credits: '' },
        songs: [
            { ...{ key: '1', fileName: '1.mp3', title: 'Uno', artists: [artist, ...guests], disc: 1 }, ...{ genres: [], moods: [], tags: [] } },
        ],
        ...more,
    });

    it('should know the names that only one can be, and the ones that have to be said', () => {
        expect(people.names).toStrictEqual([
            ...['Nirvana', 'Nirvana (Reino Unido)', 'Patrick', 'Kamikaze'],
            { name: 'Kami', artist: 'Kamikaze' },
        ]);
        expect(people.called('nirvana')).toStrictEqual([us, uk]);
        expect(people.called('NIRVANA (reino unido)')).toStrictEqual([uk]);
        expect(people.nextDetail('Nirvana')).toBe('2');
        expect(new People(getPeople({ name: 'Nirvana', detail: '2' })).nextDetail('Nirvana')).toBe('3');
        // With what else it is called, only when nobody else is called like that
        expect(new People([kamikaze, ...getPeople({ name: 'Kami', detail: 'Chile' })]).names).toContain('Kami');
    });

    it('should not send as known who can be several', () => {
        expect(people.who('Nirvana', album('Nirvana'))).toMatchObject({ state: 'unsure', person: us });
        // Who has played with the others of the record
        expect(people.who('Nirvana', album('Patrick', ['Nirvana']))).toMatchObject({ state: 'unsure', person: uk });
        expect(toCreate(album('Nirvana'), ['1'], undefined, people)).toMatchObject({
            artist: { id: 'nirvana', unsure: true },
            songs: [{ artists: [{ id: 'nirvana', unsure: true }] }],
        });
        expect(toCreate(album('Kami', ['Nadie']), ['1'], undefined, people)).toMatchObject({
            artist: 'Kami',
            songs: [{ artists: ['Kami', 'Nadie'] }],
        });
    });

    it('should send who was chosen, in the whole record', () => {
        const other = chooseArtist(album('Nirvana'), 'Nirvana', 'Nirvana (Reino Unido)');
        expect(people.doubts(other)).toStrictEqual([]);
        expect(toCreate(other, ['1'], undefined, people)).toMatchObject({
            artist: { id: uk.id },
            songs: [{ artists: [{ id: uk.id }] }],
        });

        const same = chooseArtist(album('Nirvana'), 'Nirvana', 'Nirvana');
        expect(toUpdate(same, people)).toMatchObject({ artist: { id: 'nirvana' } });

        // What is cleaned later has the name that the songs say, and it is still the same one
        const again = applyCleaning(
            { ...other, songs: [{ ...other.songs[0], artists: ['Patrick'], title: 'Uno (con Nirvana)' }] },
            { ...NO_CLEANING, rules: [...SAFE_RULES, 'guests'] },
            people.names,
        );
        expect(again.songs[0].artists).toStrictEqual(['Patrick', 'Nirvana']);
        expect(people.who('Nirvana', again)).toMatchObject({ state: 'known', person: uk });
        expect(toCreate(again, ['1'], undefined, people).songs[0].artists).toStrictEqual(['Patrick', { id: uk.id }]);
    });

    it('should create another one with what tells it apart', () => {
        const more = new People([...people.all, { name: 'Nirvana', detail: '2', albums: 0, songs: 0 }]);

        expect(toCreate(chooseArtist(album('Nirvana'), 'Nirvana', 'Nirvana (2)'), ['1'], undefined, more).artist).toStrictEqual({
            ...{ name: 'Nirvana', detail: '2' },
        });
    });

    it('should doubt of who has other genres and is of another time', () => {
        const old = album('Nirvana', [], { released: '1967' });
        const [only] = [new People([us])];
        const withGenre = (genre: string) => ({ ...old, songs: [{ ...old.songs[0], genres: [genre] }] });

        expect(only.who('Nirvana', withGenre('Psicodelia')).state).toBe('stranger');
        expect(only.who('Nirvana', withGenre('Grunge rock')).state).toBe('known');
        expect(only.who('Nirvana', { ...withGenre('Psicodelia'), released: '1996' }).state).toBe('known');
        expect(only.who('Nirvana', old).state).toBe('known');
        // It is said outside
        expect(only.who('Nirvana', { ...old, strangers: ['Nirvana'] }).state).toBe('stranger');
        expect(only.who('Nirvana', { ...old, strangers: ['Nirvana'], who: { nirvana: true } }).state).toBe('known');
        // It does not stop anybody
        expect(only.unsure({ ...old, strangers: ['Nirvana'] })).toStrictEqual([]);
    });

    it('should show a record as it is, with what is still not clear', () => {
        const saved = (unsure: string[]) =>
            toDraft({
                ...PATIO,
                unsure,
                artist: { id: uk.id, name: 'Nirvana', detail: 'Reino Unido' },
                songs: [{ ...PATIO.songs[0], artists: [{ id: uk.id, name: 'Nirvana', detail: 'Reino Unido' }] }],
            });

        expect(saved([]).artist).toBe('Nirvana (Reino Unido)');
        expect(people.doubts(saved([]))).toStrictEqual([]);
        expect(toUpdate(saved([]), people).artist).toStrictEqual({ id: uk.id });
        expect(people.doubts(saved([uk.id]))).toStrictEqual([{ name: 'Nirvana (Reino Unido)', state: 'unsure', person: uk }]);
        // Changing another thing does not say who it is
        expect(toUpdate(saved([uk.id]), people).artist).toStrictEqual({ id: uk.id, unsure: true });
    });
});
