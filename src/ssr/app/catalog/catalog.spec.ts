import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { ADA_ME, getApi, getPeople, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Catalog, CatalogAlbumDetail, CatalogTrack } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { CatalogAlbumPage } from './album/album';
import { CatalogPage } from './catalog/catalog';
import { searchCatalog } from './functions/search-catalog.function';

import { CatalogStore } from './stores/catalog.store';
import { UploadsStore } from './stores/uploads.store';

const LOOSE = { id: 'loose', name: 'loose.mp3', path: 'Rest', size: 10, type: 'audio/mpeg', createdAt: '' };
const CATALOG: Catalog = {
    albums: [
        PATIO,
        { ...PATIO, id: 'out', title: 'Hijos del agobio', state: 'withdrawn', error: 'down', missing: 1 },
        { ...PATIO, id: 'half', title: 'Sombra y luz', arriving: 1, tracks: 1 },
    ],
    loose: [LOOSE],
    trash: [{ ...LOOSE, id: 'gone', name: 'gone.png', type: 'image/png' }],
    unfinished: 2,
    used: 1000,
};

describe('Catalog', () => {
    const api = getApi();

    const render = async <T>(component: Type<T>, inputs: Record<string, unknown> = {}) => {
        const fixture = TestBed.createComponent(component);
        Object.entries(inputs).forEach(([name, value]) => fixture.componentRef.setInput(name, value));
        const screen = getScreen(fixture);
        await screen.settle();

        return { ...screen, fixture };
    };

    beforeEach(() => {
        api.catalog.get.mockResolvedValue(CATALOG);
        api.catalog.check.mockResolvedValue(undefined as never);
        api.catalog.deleteFile.mockResolvedValue();
        api.catalog.restoreFile.mockResolvedValue();
        api.me.mockResolvedValue(ADA_ME);
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });

        return TestBed.inject(SessionStore).load();
    });
    afterEach(() => vi.restoreAllMocks());

    describe('every record', () => {
        beforeEach(() => TestBed.inject(CatalogStore).load());

        it('should find records, and say why each one is waiting', async () => {
            api.catalog.get.mockResolvedValue({
                ...CATALOG,
                albums: [{ ...PATIO, note: 'Falta la pista 4' }, { ...PATIO, id: 'other', title: 'Sombra y luz', warnings: [] }],
            });
            await TestBed.inject(CatalogStore).refresh();
            const screen = await render(CatalogPage);
            const titles = () => screen.all('.row__name > :first-child').map((one) => one.textContent!.trim());

            expect(screen.text()).toContain('Falta la pista 4');
            expect(screen.text()).toContain('Sin carátula');
            await screen.write('Buscar', 'sombra');
            expect(titles()).toStrictEqual(['Sombra y luz']);
            await screen.write('Buscar', 'nada');
            expect(screen.text()).toContain('Ningún disco coincide.');
            await screen.write('Buscar', '');

            screen.all('ll-select')[0].click();
            await screen.settle();
            screen.all('ll-option').find((one) => one.textContent!.trim() === 'Con nota')!.click();
            await screen.settle();
            expect(titles()).toStrictEqual(['El patio']);
        });

        it('should tell apart the artists with the same name, and say which ones are not clear', async () => {
            const album = (id: string, detail: string, unsure: string[] = []) => ({
                ...{ ...PATIO, id, title: `Uno de ${detail}`, unsure },
                artist: { id: `triana-${detail}`, name: 'Triana', detail },
            });
            api.catalog.get.mockResolvedValue({ ...CATALOG, albums: [album('a', 'Chile'), album('b', 'Sevilla', ['triana-Sevilla'])] });
            api.catalog.vocabulary.mockResolvedValue({
                ...{ artists: [], aliases: [], genres: [], moods: [], tags: [], suggestions: true },
                people: getPeople({ name: 'Triana', detail: 'Chile', mixed: true }, 'Smash'),
            });
            const catalog = TestBed.inject(CatalogStore);
            await Promise.all([catalog.load(), catalog.loadVocabulary()]);
            const screen = await render(CatalogPage, { place: 'draft' });

            expect(screen.text()).toContain('Parecen tener juntos los discos de varios artistas');
            expect(screen.all('ll-alert a').map((one) => one.textContent)).toStrictEqual(['Triana (Chile)']);
            expect(screen.all('.row--link')).toHaveLength(2);
            expect(screen.all('.row__badges')[1].textContent).toContain('Artista por confirmar');
            const { albums } = await catalog['api'].catalog.get();
            const filter = { text: '', artist: '', warning: '', order: 'artist' as const };
            const ids = (changes: Partial<typeof filter>) => searchCatalog(albums, { ...filter, ...changes }).map(({ id }) => id);
            expect(ids({})).toStrictEqual(['a', 'b']);
            expect(ids({ artist: 'Triana (Sevilla)' })).toStrictEqual(['b']);
            expect(ids({ warning: 'unsure' })).toStrictEqual(['b']);
            expect(ids({ text: 'triana chile' })).toStrictEqual(['a']);
        });

        it('should open where there is something, and say how each one is', async () => {
            const screen = await render(CatalogPage);

            expect(screen.all('.row')).toHaveLength(2);
            expect(screen.text()).toContain('Triana · 1975 · 2 canciones');
            expect(screen.text()).toContain('1 canción');
            expect(screen.text()).toContain('Subiendo: 1');
            expect(screen.text()).toContain('Ficheros a medio subir: 2');

            screen.fixture.componentRef.setInput('place', 'withdrawn');
            await screen.settle();
            expect(screen.text()).toContain('Pendiente de Vitral');
            expect(screen.text()).toContain('Faltan: 1');

            screen.fixture.componentRef.setInput('place', 'published');
            await screen.settle();
            expect(screen.text()).toContain('No hay discos publicados');
        });

        it('should not offer to bring songs to who only keeps the catalogue', async () => {
            const before = await render(CatalogPage, { place: 'loose' });
            expect(before.text()).toContain('Subir música');

            api.me.mockResolvedValue({ ...ADA_ME, permissions: ['use', 'catalog:manage'] });
            await TestBed.inject(SessionStore).refresh();
            await before.settle();
            expect(before.text()).not.toContain('Subir música');
            expect(before.text()).not.toContain('Ficheros a medio subir');
            expect(before.text()).toContain('Los pone en uno quien puede subir música');
        });

        it('should move files to the trash and back', async () => {
            const screen = await render(CatalogPage, { place: 'loose' });

            await screen.press('A la papelera');
            expect(api.catalog.deleteFile).toHaveBeenCalledWith('loose');
            await screen.press('Deshacer');
            expect(api.catalog.restoreFile).toHaveBeenCalledWith('loose');

            screen.fixture.componentRef.setInput('place', 'trashed');
            await screen.settle();
            await screen.press('Restaurar');
            expect(api.catalog.restoreFile).toHaveBeenLastCalledWith('gone');

            api.catalog.restoreFile.mockRejectedValueOnce(new Error('down'));
            await screen.press('Restaurar');
            expect(screen.text()).toContain('No se ha podido');
        });

        it('should compare with Vitral', async () => {
            const screen = await render(CatalogPage);
            api.catalog.get.mockResolvedValue({ ...CATALOG, albums: [], loose: [], trash: [], unfinished: 0 });

            await screen.press('Comparar con Vitral');
            expect(api.catalog.check).toHaveBeenCalledOnce();
            expect(screen.all('.row')).toHaveLength(0);
        });
    });

    it('should say that it does not answer', async () => {
        api.catalog.get.mockRejectedValue(new Error('down'));
        await TestBed.inject(CatalogStore).load();

        expect((await render(CatalogPage)).all('ll-alert')).toHaveLength(1);
    });

    describe('one record', () => {
        const [one, two] = PATIO.songs;
        const songs: CatalogTrack[] = [
            { ...one, state: 'published' },
            { ...two, state: 'withdrawn' },
        ];
        const published: CatalogAlbumDetail = { ...PATIO, state: 'published', unpublished: 0, songs };
        let now: CatalogAlbumDetail;

        const open = async (album: CatalogAlbumDetail) => {
            now = album;
            await TestBed.inject(CatalogStore).loadAlbum('patio');

            return render(CatalogAlbumPage);
        };

        beforeEach(() => {
            api.catalog.album.mockImplementation(async () => now);
            api.catalog.update.mockImplementation(async (_id, { title }) => (now = { ...now, title: title! }));
            api.catalog.setState.mockImplementation(async (_id, state) => {
                return (now = { ...now, state: state === 'restored' ? 'withdrawn' : state, unpublished: 0 });
            });
            api.catalog.withdrawTrack.mockResolvedValue();
        });

        it('should save what is written, and publish it', async () => {
            const screen = await open(PATIO);
            expect(screen.text()).toContain('Borrador');

            await screen.write('Título', 'El patio (vivo)');
            await screen.press('Deshacer');
            expect(screen.field('Título').value).toBe('El patio');

            await screen.write('Título', '');
            await screen.press('Publicar');
            expect(screen.text()).toContain('Falta el título');
            expect(api.catalog.setState).not.toHaveBeenCalled();

            await screen.write('Título', 'El patio (vivo)');
            await screen.press('Publicar');
            expect(api.catalog.update).toHaveBeenCalledWith('patio', expect.objectContaining({ artist: 'Triana' }));
            expect(api.catalog.setState).toHaveBeenCalledWith('patio', 'published');
            expect(screen.all('h1')[0].textContent).toBe('El patio (vivo)');
            expect(() => screen.button('Publicar')).toThrow();
        });

        it('should not publish it until somebody says who its artists are', async () => {
            const unsure = { ...PATIO, unsure: ['triana'] };
            api.catalog.album.mockResolvedValue(unsure);
            api.catalog.vocabulary.mockResolvedValue({
                ...{ artists: [], aliases: [], genres: [], moods: [], tags: [], suggestions: false },
                people: getPeople('Triana', { name: 'Triana', detail: 'Chile' }),
            });
            const catalog = TestBed.inject(CatalogStore);
            await Promise.all([catalog.loadAlbum('patio'), catalog.loadVocabulary()]);
            const screen = await render(CatalogAlbumPage);
            expect(screen.text()).toContain('Hay varios artistas que se llaman «Triana»');

            api.catalog.setState.mockRejectedValueOnce(Object.assign(new Error(), { code: 'ARTIST_UNSURE' }));
            await screen.press('Publicar');
            expect(screen.text()).toContain('Antes de publicarlo, di cuál es cada artista');

            screen.all('.choice')[0].click();
            await screen.settle();
            expect(screen.text()).not.toContain('Hay varios artistas');
            api.catalog.update.mockResolvedValue(PATIO);
            api.catalog.setState.mockResolvedValue(PATIO);
            await screen.press('Publicar');
            expect(api.catalog.update).toHaveBeenLastCalledWith('patio', expect.objectContaining({ artist: { id: 'triana' } }));
            expect(api.catalog.setState).toHaveBeenLastCalledWith('patio', 'published');
        });

        it('should withdraw it, and take it to the trash and out of it', async () => {
            const screen = await open(published);
            const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);

            await screen.press('Retirar');
            expect(api.catalog.setState).toHaveBeenLastCalledWith('patio', 'withdrawn');

            await screen.press('A la papelera');
            await screen.press('Cancelar');
            expect(api.catalog.setState).toHaveBeenCalledOnce();
            await screen.press('A la papelera');
            await screen.press('A la papelera');
            expect(api.catalog.setState).toHaveBeenLastCalledWith('patio', 'trashed');
            expect(navigate).toHaveBeenCalledWith(['/catalog']);

            expect(screen.all('app-album-editor')[0].hasAttribute('inert')).toBe(true);
            await screen.press('Restaurar');
            expect(api.catalog.setState).toHaveBeenLastCalledWith('patio', 'restored');
        });

        it('should take songs out, and leave them as they were', async () => {
            const screen = await open(published);
            const choose = async (song: string, option: string) => {
                await screen.press(`Opciones de ${song}`);
                screen.all('[ll-menu-item]').find((item) => item.textContent!.includes(option))!.click();
                await screen.settle();
            };
            expect(screen.text()).toContain('Retirada');

            await choose('Luminosa mañana', 'Volver a mostrarla');
            expect(api.catalog.withdrawTrack).toHaveBeenLastCalledWith('two', false);
            await choose('Abre la puerta', 'Retirar esta');
            expect(api.catalog.withdrawTrack).toHaveBeenLastCalledWith('one', true);

            await screen.write('Título', 'Otro');
            api.catalog.deleteFile.mockImplementation(async () => void (now = { ...now, songs: [songs[1]] }));
            await choose('Abre la puerta', 'papelera');
            expect(screen.all('.song')).toHaveLength(1);
            expect(screen.field('Título').value).toBe('Otro');

            // Nobody has to publish again what was seen
            screen
                .all('.ll-snack-bar button')
                .find((one) => one.textContent!.includes('Deshacer'))!
                .click();
            await screen.settle();
            await vi.waitFor(() => expect(api.catalog.setState).toHaveBeenLastCalledWith('patio', 'published'));
        });

        it('should change its cover', async () => {
            const screen = await open(PATIO);
            const uploads = TestBed.inject(UploadsStore);
            vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(function (this: HTMLInputElement) {
                Object.defineProperty(this, 'files', { value: [new File(['x'], 'cover.png')] });
                this.dispatchEvent(new Event('change'));
            });
            vi.spyOn(uploads, 'uploadCover').mockResolvedValue('original');
            vi.stubGlobal('createImageBitmap', vi.fn().mockRejectedValue(new DOMException('', 'InvalidStateError')));

            await screen.press('Poner carátula');
            expect(screen.text()).toContain('no sabe abrir esa imagen');

            vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: () => {} }));
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {} } as never);
            vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'])));
            api.catalog.setCover.mockResolvedValue({ ...PATIO, coverId: 'new' });
            await screen.press('Poner carátula');
            await vi.waitFor(() =>
                expect(api.catalog.setCover).toHaveBeenCalledWith('patio', expect.objectContaining({ fileId: 'original' })),
            );
            vi.unstubAllGlobals();

        });

        it('should say what is left, and what is wrong', async () => {
            const screen = await open({
                ...{ ...PATIO, arriving: 1, missing: 1, wanted: 'published' },
                songs: [
                    { ...one, state: 'arriving' },
                    { ...two, state: 'missing' },
                ],
            });
            expect(screen.text()).toContain('Se publicará cuando lleguen');
            expect(screen.text()).toContain('ya no están en Vitral: 1');
            expect(screen.text()).toContain('A medias');

            now = { ...PATIO, error: 'down' };
            await TestBed.inject(CatalogStore).refreshAlbum();
            await screen.settle();
            expect(screen.text()).toContain('Se reintenta solo');
        });

        it('should say that it is not there', async () => {
            api.catalog.album.mockRejectedValue(Object.assign(new Error('no'), { status: 404 }));
            await TestBed.inject(CatalogStore).loadAlbum('patio');

            expect((await render(CatalogAlbumPage)).text()).toContain('Este disco no está');
        });
    });
});
