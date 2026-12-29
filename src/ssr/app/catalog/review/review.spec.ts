import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Catalog, Suggestion } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { CatalogAlbumPage } from '../album/album';
import { CatalogPage } from '../catalog/catalog';
import { toDraft } from '../functions/album-form.function';
import { completeLabels, lacksLabels } from '../functions/complete-labels.function';
import { CatalogStore } from '../stores/catalog.store';

import { ReviewPage } from './review';

const FOUND: Suggestion = {
    ...{ title: 'El Patio', artist: 'Triana', type: 'album', released: '1975-04-14' },
    ...{ genres: ['Rock', 'Flamenco rock', 'Pop'], url: 'https://musicbrainz.org/release-group/one' },
};
const [ONE, TWO] = PATIO.songs;
const EMPTY = { ...PATIO, released: undefined, songs: [{ ...ONE, genres: [] }, { ...TWO, year: 1974 }] };
const CATALOG: Catalog = {
    albums: [
        { ...PATIO, id: 'patio' },
        { ...PATIO, id: 'out', title: 'Hijos del agobio', state: 'published', unlabelled: 1 },
        { ...PATIO, id: 'done', title: 'Sombra y luz', unlabelled: 0 },
        { ...PATIO, id: 'gone', title: 'En la basura', state: 'trashed' },
    ],
    ...{ loose: [], trash: [], unfinished: 0, used: 0 },
};

describe('What is not labelled', () => {
    const api = getApi();
    const start = async (suggestions = true) => {
        api.catalog.vocabulary.mockResolvedValue({
            ...{ artists: [], aliases: [], people: [], genres: [], moods: [], tags: [], suggestions },
        });
        const store = TestBed.inject(CatalogStore);
        await store.loadVocabulary();
        await store.load();

        return store;
    };
    const render = async (component: typeof CatalogAlbumPage | typeof CatalogPage | typeof ReviewPage) => {
        const screen = getScreen(TestBed.createComponent<unknown>(component));
        await screen.settle();

        return screen;
    };

    beforeEach(() => {
        api.catalog.get.mockResolvedValue(CATALOG);
        api.catalog.album.mockResolvedValue(EMPTY);
        api.catalog.suggestion.mockReset().mockResolvedValue({ suggestion: FOUND });
        api.catalog.update.mockReset().mockResolvedValue({ ...PATIO, unlabelled: 0 });
        api.me.mockResolvedValue(ADA_ME);
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });

        return TestBed.inject(SessionStore).load();
    });
    afterEach(() => document.body.replaceChildren());

    it('should be completed without changing what somebody wrote', () => {
        const draft = toDraft(EMPTY);
        const { released, songs } = completeLabels(draft, { genres: ['Flamenco'], released: '1975-04-14' });

        expect(lacksLabels(draft)).toBe(true);
        expect(released).toBe('1975-04-14');
        expect(songs.map(({ genres, year }) => ({ genres, year }))).toStrictEqual([
            { genres: ['Flamenco'], year: 1975 },
            { genres: ['Rock'], year: 1974 },
        ]);
        expect(completeLabels(draft, { genres: [] })).toMatchObject({ released: '', songs: [{ year: undefined }, {}] });
        expect(lacksLabels(completeLabels(draft, { genres: ['Pop'], released: '1975' }))).toBe(false);
    });

    it('should be reviewed one record after the other', async () => {
        await start();
        const catalog = await render(CatalogPage);
        expect(catalog.text()).toContain('Repasar etiquetas');

        const screen = await render(ReviewPage);
        // What people can listen to goes first
        expect(screen.all('.row h2').map((one) => one.textContent)).toStrictEqual(['Hijos del agobio', 'El patio']);
        expect(screen.text()).toContain('Canciones sin género o sin año: 1');

        await screen.press('Buscar datos de todos');
        expect(api.catalog.suggestion.mock.calls).toStrictEqual([['out'], ['patio']]);
        expect(screen.text()).toContain('El Patio, de Triana');
        expect(screen.all<HTMLAnchorElement>('a[target]')[0].href).toBe(FOUND.url);

        // Of the last one. Its first two genres are chosen
        await screen.press('Rock');
        await screen.press('Pop');
        await screen.press('Completar y guardar');
        const [id, { released, songs }] = api.catalog.update.mock.calls[0];
        expect([id, released]).toStrictEqual(['patio', '1975-04-14']);
        expect(songs!.map(({ genres, year }) => [genres, year])).toStrictEqual([
            [['Flamenco rock', 'Pop'], 1975],
            [['Rock'], 1974],
        ]);
        expect(document.body.textContent).toContain('«El patio» ya tiene sus etiquetas');
        expect(screen.all('.row')).toHaveLength(1);
    });

    it('should give the year of the record to the songs without one', async () => {
        await start(false);
        const screen = await render(ReviewPage);
        api.catalog.album.mockResolvedValue({ ...EMPTY, released: '1975-04-14' });
        api.catalog.update.mockResolvedValue({ ...PATIO, unlabelled: 1, undated: 0 });

        await screen.press('Poner 1975, el año del disco');
        const [, { released, songs }] = api.catalog.update.mock.calls[0];
        expect(released).toBe('1975-04-14');
        expect(songs!.map(({ year }) => year)).toStrictEqual([1975, 1974]);
        // It has no genre yet
        expect(document.body.textContent).toContain('aún le faltan etiquetas');
        expect(screen.all('.row')).toHaveLength(2);
    });

    it('should save the year as it is written', async () => {
        const store = await start(false);
        api.catalog.album.mockResolvedValue(PATIO);
        await store.loadAlbum('patio');
        const screen = await render(CatalogAlbumPage);
        expect(screen.text()).not.toContain('Guardar');

        await screen.write('Año de las canciones', '1975');
        await screen.press('Guardar');
        expect(api.catalog.update.mock.calls[0][1].songs!.map(({ year }) => year)).toStrictEqual([1975, 1975]);
    });

    it('should say when nobody knows a record, or nobody answers', async () => {
        await start();
        const screen = await render(ReviewPage);
        api.catalog.suggestion.mockResolvedValueOnce({}).mockRejectedValueOnce(new Error('down'));

        await screen.press('Buscar datos');
        expect(screen.text()).toContain('MusicBrainz no conoce este disco');
        await screen.press('Buscar otra vez');
        expect(screen.text()).toContain('MusicBrainz no responde');
        api.catalog.suggestion.mockResolvedValueOnce({ suggestion: { ...FOUND, genres: [], released: undefined } });
        await screen.press('Buscar otra vez');
        expect(screen.text()).toContain('Nadie ha dicho de qué género es');
        expect(screen.button('Completar y guardar').disabled).toBe(true);
    });

    it('should be done by hand when nobody can be asked', async () => {
        await start(false);
        const screen = await render(ReviewPage);

        expect(screen.text()).toContain('METADATA_CONTACT');
        expect(screen.text()).not.toContain('Buscar datos');
        expect(screen.all('.row a')).toHaveLength(2);

        api.catalog.get.mockResolvedValue({ ...CATALOG, albums: [] });
        await TestBed.inject(CatalogStore).load();
        await screen.settle();
        expect(screen.text()).toContain('Todas las canciones tienen género y año');
    });

    it('should fill in the record that is open, for somebody to save it', async () => {
        const store = await start();
        await store.loadAlbum('patio');
        const screen = await render(CatalogAlbumPage);

        expect(screen.text()).toContain('¿Faltan etiquetas?');
        await screen.press('Buscar datos');
        await screen.press('Completar');
        expect(api.catalog.update).not.toHaveBeenCalled();
        // There is nothing else to ask
        expect(screen.text()).not.toContain('¿Faltan etiquetas?');
        await screen.press('Guardar');
        expect(api.catalog.update).toHaveBeenCalledWith('patio', expect.objectContaining({ released: '1975-04-14' }));
    });
});
