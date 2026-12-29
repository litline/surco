import { TestBed } from '@angular/core/testing';

import { RtcConnection } from '@litline/vitral/transfer';

import { getApi, getPeople, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Upload } from '@package';

import { CatalogStore } from '../stores/catalog.store';
import { UploadsStore } from '../stores/uploads.store';

import { UploadPage } from './upload';

const DATE = 1_700_000_000_000;
const song = (path: string, name: string) => ({ file: new File(['content'], name, { lastModified: DATE }), path });
const MUSIC = [
    song('Triana - El patio (1975)', '01 - Abre la puerta.mp3'),
    song('Triana - El patio (1975)', '02 - Luminosa mañana.mp3'),
    { file: new File(['x'], 'cover.jpg', { type: 'image/jpeg', lastModified: DATE }), path: 'Triana - El patio (1975)' },
    { file: new File(['x'], 'notes.txt'), path: 'Triana - El patio (1975)' },
];

/** `Triana - Sombra y luz/`, with a song and its cover */
const ZIP =
    'UEsDBBQAAAAAAA14nV2h7u0zBAAAAAQAAAArAAAAVHJpYW5hIC0gU29tYnJhIHkgbHV6LzAxIC0gVW5hIGhpc3RvcmlhLm1wM3NvbmdQSwMEFA' +
    'AAAAAADXidXYMW3IwBAAAAAQAAAB8AAABUcmlhbmEgLSBTb21icmEgeSBsdXovZnJvbnQuanBneFBLAQIUAxQAAAAAAA14nV2h7u0zBAAAAAQA' +
    'AAArAAAAAAAAAAAAAACAAQAAAABUcmlhbmEgLSBTb21icmEgeSBsdXovMDEgLSBVbmEgaGlzdG9yaWEubXAzUEsBAhQDFAAAAAAADXidXYMW3I' +
    'wBAAAAAQAAAB8AAAAAAAAAAAAAAIABTQAAAFRyaWFuYSAtIFNvbWJyYSB5IGx1ei9mcm9udC5qcGdQSwUGAAAAAAIAAgCmAAAAiwAAAAAA';

describe('UploadPage', () => {
    const api = getApi();
    const put = vi.fn();
    let store: UploadsStore;

    const render = async () => {
        const fixture = TestBed.createComponent(UploadPage);
        const screen = getScreen(fixture);
        await screen.settle();

        return {
            ...screen,
            choose: async (files = MUSIC) => {
                await store.add(files);
                await screen.settle();
            },
            /** The window of the browser */
            picks: (...files: { file: File; path: string }[]) => {
                files.forEach(({ file, path }) =>
                    Object.defineProperty(file, 'webkitRelativePath', { value: `${path}/${file.name}`, configurable: true }),
                );
                vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (this: HTMLInputElement) {
                    Object.defineProperty(this, 'files', { value: files.map(({ file }) => file) });
                    this.dispatchEvent(new Event('change'));
                });
            },
        };
    };

    beforeEach(() => {
        put.mockImplementation(async ({ onBytes }, data) => onBytes(data.length));
        vi.stubGlobal('RTCPeerConnection', class {});
        vi.spyOn(RtcConnection, 'open').mockImplementation(async (_stun, connect) => {
            await connect('offer');
            return { put, close: () => {}, roundTrip: async () => undefined } as unknown as RtcConnection;
        });
        vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: () => {} }));
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {} } as never);
        vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'])));
        URL.createObjectURL = vi.fn(() => 'blob:cover');
        URL.revokeObjectURL = vi.fn();
        api.uploads.known.mockResolvedValue([]);
        api.uploads.create.mockImplementation(
            async ({ name }) => ({ id: name, token: 'token', partSize: 10, parts: [] as number[] }) as unknown as Upload,
        );
        api.uploads.complete.mockResolvedValue(undefined as never);
        api.uploads.cancel.mockResolvedValue();
        api.connections.settings.mockResolvedValue({ stunUrls: [] } as never);
        api.connections.connect.mockResolvedValue({ sdp: 'answer' });
        api.catalog.get.mockResolvedValue({ albums: [], loose: [], trash: [], unfinished: 0, used: 0 });
        api.catalog.vocabulary.mockResolvedValue({
            ...{ artists: [], aliases: [], people: [], genres: [], moods: [], tags: [], suggestions: false },
        });
        api.catalog.homonyms.mockResolvedValue({ others: [] });
        api.catalog.create.mockResolvedValue(PATIO);
        api.catalog.setCover.mockResolvedValue(PATIO);
        api.catalog.setState.mockResolvedValue(PATIO);
        api.catalog.deleteFile.mockResolvedValue();
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        store = TestBed.inject(UploadsStore);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('should upload a folder, propose its record and publish it', async () => {
        const screen = await render();
        expect(screen.text()).toContain('Nada por revisar');

        screen.picks(...MUSIC);
        await screen.press('Elegir carpeta');
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(1));
        await screen.settle();
        expect(store.drafts()[0]).toMatchObject({
            album: {
                ...{ title: 'El patio', artist: 'Triana', released: '1975' },
                songs: [
                    { title: 'Abre la puerta', track: 1 },
                    { title: 'Luminosa mañana', track: 2 },
                ],
            },
            cover: { url: 'blob:cover' },
        });
        await vi.waitFor(() => expect(api.uploads.complete).toHaveBeenCalledTimes(2));

        await screen.write('Título', 'El patio (remasterizado)');
        await screen.press('Publicar');
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(0));
        await screen.settle();
        expect(api.catalog.create).toHaveBeenCalledWith(
            expect.objectContaining({
                title: 'El patio (remasterizado)',
                songs: [
                    expect.objectContaining({ id: '01 - Abre la puerta.mp3' }),
                    expect.objectContaining({ id: '02 - Luminosa mañana.mp3' }),
                ],
            }),
        );
        expect(api.catalog.setCover).toHaveBeenCalledWith('patio', expect.objectContaining({ fileId: 'cover.jpg' }));
        expect(api.catalog.setState).toHaveBeenCalledWith('patio', 'published');
        expect(screen.text()).toContain('Se publica cuando llegan todas');
        // Its original also has to arrive
        await vi.waitFor(() => expect(api.uploads.complete).toHaveBeenCalledTimes(3));
        await vi.waitFor(() => expect(store.progress()).toBeUndefined());
    });

    it('should not forget the songs that arrive before their record is proposed', async () => {
        let look = () => {};
        const looked = new Promise<void>((resolve) => (look = resolve));
        vi.stubGlobal('createImageBitmap', async () => {
            await looked;

            return { width: 1, height: 1, close: () => {} };
        });
        const adding = store.add(MUSIC);
        await vi.waitFor(() => expect(api.uploads.complete).toHaveBeenCalledTimes(2));
        // The screen has already seen that nothing is on its way
        await vi.waitFor(() => expect([...store.views().values()].map(({ status }) => status)).toContain('done'));
        await vi.waitFor(() => expect(store.progress()).toBeUndefined());
        look();
        await adding;

        await expect(store.save(store.drafts()[0].key, true)).resolves.toBe(true);
        expect(api.catalog.create).toHaveBeenCalledOnce();
    });

    it('should clean every record at once, and go back', async () => {
        const screen = await render();
        const guest = (path: string) => song(path, '01 - Abre la puerta (con Smash).mp3');

        await screen.choose([guest('Triana - El patio'), guest('Triana - Sombra y luz')]);
        await screen.press('Revisar El patio');
        await screen.press('Invitados a Artistas');
        const titles = () => store.drafts().map(({ album }) => album.songs[0].title);
        expect(titles()).toStrictEqual(['Abre la puerta', 'Abre la puerta (con Smash)']);

        await screen.press('Usar en todos los discos');
        expect(titles()).toStrictEqual(['Abre la puerta', 'Abre la puerta']);
        // The one of the notice, which is the last one
        await screen.press('Deshacer');
        expect(titles()).toStrictEqual(['Abre la puerta', 'Abre la puerta (con Smash)']);
    });

    it('should not upload what there is, and go on with what was left halfway', async () => {
        const screen = await render();
        const known = { name: '', path: '', id: '1' };
        api.uploads.known.mockResolvedValue([
            { ...known, index: 0, state: 'arrived', album: { id: 'patio', title: 'El patio' } },
            { ...known, index: 1, id: '2', state: 'arriving', album: { id: 'patio', title: 'El patio' } },
        ] as never);

        await screen.choose(MUSIC.slice(0, 2));
        expect(screen.text()).toContain('Ya estaban en el catálogo: 1');
        expect(store.drafts()).toHaveLength(0);
        await vi.waitFor(() => expect(api.uploads.complete).toHaveBeenCalledOnce());

        api.uploads.known.mockResolvedValue([{ ...known, index: 0, state: 'arrived' }] as never);
        await screen.choose([song('Loose', 'Loose.mp3')]);
        expect(store.drafts()).toHaveLength(1);
        expect(api.uploads.create).toHaveBeenCalledOnce();
    });

    it('should say that there is no music', async () => {
        const screen = await render();

        screen.picks(MUSIC[3]);
        await screen.press('Elegir canciones');
        await vi.waitFor(() => expect(screen.text()).toContain('Ahí no hay música'));
    });

    it('should tell what fails, and try again', async () => {
        const screen = await render();
        api.uploads.create.mockRejectedValue(Object.assign(new Error('full'), { status: 409, code: 'QUOTA_EXCEEDED' }));

        await screen.choose(MUSIC.slice(0, 2));
        await vi.waitFor(() => expect(store.progress()?.failed).toBe(2));
        await screen.settle();
        expect(screen.text()).toContain('No han podido subir: 2');

        await screen.press('Publicar');
        await vi.waitFor(() => expect(store.drafts()[0].failure).toBe('QUOTA_EXCEEDED'));
        await screen.settle();
        expect(screen.text()).toContain('No queda espacio para la música');
        const leaving = new Event('beforeunload', { cancelable: true });
        window.dispatchEvent(leaving);
        expect(leaving.defaultPrevented).toBe(true);

        api.uploads.create.mockImplementation(async ({ name }) => {
            return { id: name, token: 'token', partSize: 10, parts: [] as number[] } as unknown as Upload;
        });
        await screen.press('Reintentar');
        await vi.waitFor(() => expect(store.progress()).toBeUndefined());
    });

    it('should not repeat a record that was created before something failed', async () => {
        const screen = await render();
        await screen.choose();
        api.catalog.setState.mockRejectedValueOnce(new Error('down'));

        await screen.press('Publicar');
        await vi.waitFor(() => expect(store.drafts()[0]).toMatchObject({ failure: 'UNKNOWN', savedAs: 'patio' }));
        await expect(store.save(store.drafts()[0].key, true)).resolves.toBe(true);
        expect(api.catalog.create).toHaveBeenCalledOnce();
    });

    it('should add songs to a record that there is, unless it is said', async () => {
        api.catalog.get.mockResolvedValue({ albums: [PATIO], loose: [], trash: [], unfinished: 0, used: 0 });
        await TestBed.inject(CatalogStore).load();
        const screen = await render();
        await screen.choose(MUSIC.slice(0, 2));
        const [{ key }] = store.drafts();
        expect(store.drafts()[0]).toMatchObject({ join: true, into: { id: 'patio' } });

        await screen.press('Revisar El patio');
        expect(screen.text()).toContain('«El patio» ya está en el catálogo');
        await store.save(key, false);
        expect(api.catalog.create).toHaveBeenCalledWith(expect.objectContaining({ albumId: 'patio' }));
        expect(api.catalog.setState).not.toHaveBeenCalled();
    });

    it('should not publish a record until somebody says whose it is', async () => {
        const people = getPeople({ name: 'Triana', songs: 9 }, { name: 'Triana', detail: 'Chile' });
        api.catalog.vocabulary.mockResolvedValue({
            ...{ artists: [], aliases: [], people, genres: [], moods: [], tags: [], suggestions: true },
        });
        api.catalog.get.mockResolvedValue({
            ...{ loose: [], trash: [], unfinished: 0, used: 0 },
            albums: [{ ...PATIO, artist: { id: 'triana-chile-', name: 'Triana', detail: 'Chile' } }],
        });
        // By its songs, it is the other one
        api.catalog.homonyms.mockResolvedValue({ others: [{ record: 0, artistId: 'triana-chile-' }] });
        const catalog = TestBed.inject(CatalogStore);
        await Promise.all([catalog.load(), catalog.loadVocabulary()]);
        const screen = await render();
        await screen.choose();

        expect(api.catalog.homonyms).toHaveBeenCalledWith([
            { artistId: 'triana', songs: ['Abre la puerta', 'Luminosa mañana'] },
        ]);
        await screen.press('Revisar El patio');
        expect(screen.text()).toContain('Hay varios artistas que se llaman «Triana (Chile)»');
        expect(screen.text()).not.toContain('ya está en el catálogo');
        await screen.press('Publicar');
        expect(api.catalog.create).not.toHaveBeenCalled();
        expect(screen.text()).toContain('Antes de publicarlo, di cuál es cada artista');

        await screen.press('Triana (Chile)');
        // Now it is known where its songs can go
        expect(screen.text()).toContain('«El patio» ya está en el catálogo');
        await screen.press('Publicar');
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(0));
        expect(api.catalog.create).toHaveBeenCalledWith(expect.objectContaining({ artist: { id: 'triana-chile-' }, albumId: 'patio' }));
    });

    it('should say that a record does not seem to be of who has that name', async () => {
        api.catalog.vocabulary.mockResolvedValue({
            ...{ artists: [], aliases: [], people: getPeople('Triana'), genres: [], moods: [], tags: [], suggestions: true },
        });
        api.catalog.homonyms.mockResolvedValue({ others: [{ record: 0 }] });
        await TestBed.inject(CatalogStore).loadVocabulary();
        const screen = await render();
        await screen.choose();
        await screen.press('Revisar El patio');
        expect(screen.text()).toContain('Este disco no parece del «Triana» que ya está en el catálogo');
        const [{ key }] = store.drafts();

        await screen.press('Otro artista que se llama «Triana»');
        await screen.press('Crear');
        expect(screen.text()).not.toContain('Este disco no parece');
        store.changeAll([key], { artist: 'Triana', sure: true, genres: [], tags: [] });
        await screen.settle();
        expect(screen.text()).not.toContain('Este disco no parece');
        store.changeAll([key], { artist: 'Triana (2)', genres: [], tags: [] });
        await store.save(key, false);
        expect(api.catalog.create).toHaveBeenCalledWith(expect.objectContaining({ artist: { name: 'Triana', detail: '2' } }));
    });

    it('should save all of them, and open the one that is not ready', async () => {
        const screen = await render();
        await screen.choose([...MUSIC, song('', 'Marea.mp3')]);
        expect(store.drafts()).toHaveLength(2);

        await screen.press('Publicar todos');
        expect(screen.text()).toContain('Artistas nuevos que se van a crear: «Triana»');
        expect(screen.text()).toContain('Con avisos: 1');
        await screen.press('Cancelar');
        expect(api.catalog.create).not.toHaveBeenCalled();
        await screen.press('Publicar todos');
        await screen.press('Publicar todos igualmente');
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(1));
        await vi.waitFor(async () => {
            await screen.settle();
            expect(screen.text()).toContain('Falta el artista');
        });
        expect(screen.text()).toContain('Falta algo por rellenar');
    });

    it('should take songs and covers out, and change them', async () => {
        const screen = await render();
        await screen.choose();
        await vi.waitFor(() => expect(api.uploads.complete).toHaveBeenCalledTimes(2));
        await screen.press('Revisar El patio');

        await screen.press('Quitar Abre la puerta');
        expect(api.catalog.deleteFile).toHaveBeenCalledWith('01 - Abre la puerta.mp3');

        screen.picks({ file: new File(['y'], 'other.png', { type: 'image/png' }), path: '' });
        await screen.press('Cambiar carátula');
        await vi.waitFor(() => expect(store.drafts()[0].cover?.key).toContain('other.png'));
        // The one that there was can still be chosen
        expect(store.drafts()[0].covers).toHaveLength(2);
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        await screen.press('cover.jpg');
        expect(store.drafts()[0].cover?.name).toBe('cover.jpg');
        await screen.press('cover.jpg');
        expect(store.drafts()[0].cover).toBeUndefined();
        await screen.press('other.png');

        await screen.press('Descartar');
        await screen.press('Cancelar');
        expect(store.drafts()).toHaveLength(1);
        await store.removeSong(store.drafts()[0].key, store.drafts()[0].album.songs[0].key);
        await screen.settle();
        expect(store.drafts()).toHaveLength(0);
        expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
        expect(api.catalog.deleteFile).toHaveBeenLastCalledWith('02 - Luminosa mañana.mp3');
    });

    it('should publish only what has nothing to look at', async () => {
        const screen = await render();
        const ids = ['first', 'second'];
        api.catalog.create.mockImplementation(async () => ({ ...PATIO, id: ids.shift()! }));
        await screen.choose([...MUSIC, song('Triana - Sombra y luz', '01 - Una historia.mp3')]);

        await screen.press('Publicar todos');
        expect(screen.text()).toContain('Sombra y luzSin carátula');
        await screen.press('Publicar 1 y dejar el resto en borrador');
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(0));
        expect(api.catalog.create).toHaveBeenCalledTimes(2);
        expect(api.catalog.setState.mock.calls).toStrictEqual([['first', 'published']]);

        // Once it arrives, people can listen to it
        await screen.settle();
        expect(screen.text()).toContain('Se publica cuando llegan todas');
        api.catalog.get.mockResolvedValue({
            ...{ albums: [{ ...PATIO, id: 'first', state: 'published' }], loose: [], trash: [], unfinished: 0, used: 0 },
        });
        await TestBed.inject(CatalogStore).refresh();
        await screen.settle();
        expect(screen.text()).not.toContain('Se publica cuando llegan todas');
        expect(screen.text()).toContain('Publicado');
    });

    it('should say that nobody is written as its artist', async () => {
        const screen = await render();
        await screen.choose([song('', '01 - Uno.mp3')]);

        store.change(store.drafts()[0].key, { album: { ...store.drafts()[0].album, artist: '' } });
        expect(store.review().checked.get(store.drafts()[0].key)!.warnings).toContainEqual({ code: 'mistakes', what: '' });
    });

    it('should save all of them as drafts', async () => {
        const screen = await render();
        await screen.choose([...MUSIC, song('Triana - Sombra y luz', '01 - Una historia.mp3')]);

        await screen.press('Guardar todos como borrador');
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(0));
        expect(api.catalog.create).toHaveBeenCalledTimes(2);
        expect(api.catalog.setState).not.toHaveBeenCalled();
    });

    it('should join the pieces of a record', async () => {
        const screen = await render();
        const songs = [song('Triana - El patio', '01 - Uno.mp3'), song('Triana - El patio', '02 - Dos.mp3')];
        await screen.choose([...songs, song('Triana - Otro', '03 - Tres.mp3'), MUSIC[2]]);
        const [patio, other] = store.drafts();

        expect(screen.text()).not.toContain('Parecen un solo disco');
        // As if its tag had said something else
        store.change(other.key, { folders: patio.folders });
        await screen.settle();
        expect(screen.text()).toContain('Parecen un solo disco: El patio (2) · Otro (1)');
        await screen.press('Juntar en «El patio»');
        expect(store.drafts()).toHaveLength(1);
        expect(store.drafts()[0].album.songs.map(({ title }) => title)).toStrictEqual(['Uno', 'Dos', 'Tres']);
        store.join([patio.key]);
        expect(store.drafts()).toHaveLength(1);
        expect(api.catalog.deleteFile).not.toHaveBeenCalled();
    });

    it('should not take for a cover an image that is in several records', async () => {
        const icon = (path: string) => ({ file: new File(['icon'], 'Folder.jpg', { type: 'image/jpeg', lastModified: DATE }), path });
        const screen = await render();
        await screen.choose([
            ...[song('Triana - Uno', '01 - A.mp3'), song('Triana - Dos', '01 - B.mp3')],
            ...[icon('Triana - Uno'), icon('Triana - Dos')],
        ]);

        expect(store.drafts().map(({ cover }) => cover)).toStrictEqual([undefined, undefined]);
        await screen.press('Revisar Uno');
        expect(screen.text()).toContain('está también en otros discos');
        // Somebody can say that it is right
        await screen.press('Folder.jpg');
        expect(store.drafts()[0].cover).toMatchObject({ name: 'Folder.jpg', width: 1, height: 1 });
    });

    it('should ask for the artists that are nearly the same', async () => {
        const screen = await render();
        await screen.choose([
            ...[song('Extremoduro - Uno', '01 - A.mp3'), song('Extremoduro - Uno', '02 - B.mp3')],
            song('Extremeduro - Dos', '01 - C.mp3'),
        ]);

        await screen.press('Revisar Dos');
        expect(screen.text()).toContain('«Extremeduro» sería un artista nuevo. ¿Es Extremoduro?');
        await screen.press('Cambiar a Extremoduro');
        expect(store.drafts()[1].album).toMatchObject({ artist: 'Extremoduro', songs: [{ artists: ['Extremoduro'] }] });
        await screen.press('Deshacer');
        expect(store.drafts()[1].album.artist).toBe('Extremeduro');
    });

    it('should change several records at once', async () => {
        const screen = await render();
        await screen.choose([song('Triana - Uno', '01 - A.mp3'), song('Triana - Dos', '01 - B.mp3'), song('Smash - Tres', '01 - C.mp3')]);
        const check = async (label: string) => {
            (screen.all(`input[aria-label="${label}"]`)[0] ?? screen.all('.batch input')[0]).click();
            await screen.settle();
        };

        await check('all');
        expect(screen.text()).toContain('Elegidos: 3');
        await check('Elegir Tres');
        expect(screen.text()).toContain('Elegidos: 2');
        await screen.write('Artista', 'Otra');
        await screen.pick('Géneros', 'Rock');
        await screen.press('Cambiar en 2');
        expect(store.drafts().map(({ album }) => [album.artist, album.songs[0].artists, album.songs[0].genres])).toStrictEqual([
            ...[['Otra', ['Otra'], ['Rock']], ['Otra', ['Otra'], ['Rock']], ['Smash', ['Smash'], []]],
        ]);
        expect(screen.text()).not.toContain('Elegidos');
        // It is not in the catalogue yet, but it is suggested
        expect(store.words()).toStrictEqual({ artists: ['Otra', 'Smash'], genres: ['Rock'], moods: [], tags: [] });

        await screen.press('Deshacer');
        expect(store.drafts()[0].album.artist).toBe('Triana');
    });

    it('should open a zip as if it was a folder', async () => {
        const screen = await render();
        const bytes = Uint8Array.from(atob(ZIP), (char) => char.charCodeAt(0));

        screen.picks(
            { file: new File([bytes], 'Triana.zip'), path: '' },
            { file: new File(['not a zip'], 'Rota.zip'), path: '' },
        );
        await screen.press('Elegir canciones o zips');
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(1));
        await screen.settle();
        expect(store.drafts()[0]).toMatchObject({
            album: { title: 'Sombra y luz', artist: 'Triana', songs: [{ title: 'Una historia', track: 1 }] },
            cover: { name: 'front.jpg' },
        });
        expect(screen.text()).toContain('No se han podido abrir: Rota.zip');
        expect(store.opening()).toBeUndefined();
    });

    it('should ask the app of Linux for what is left in its window', async () => {
        const screen = await render();
        const drag = async (detail: string) => {
            dispatchEvent(new CustomEvent('appdrag', { detail }));
            await screen.settle();

            return screen.all('main.dragged').length > 0;
        };
        await expect(drag('over')).resolves.toBe(true);
        await expect(drag('out')).resolves.toBe(false);
        await drag('over');

        screen.picks(...MUSIC);
        dispatchEvent(new CustomEvent('appdrag', { detail: 'drop' }));
        // The app only gives it while it is telling it
        expect(HTMLInputElement.prototype.click).toHaveBeenCalledOnce();
        await vi.waitFor(() => expect(store.drafts()).toHaveLength(1));
        await screen.settle();
        expect(screen.all('main.dragged')).toHaveLength(0);
        expect(store.drafts()[0].album.title).toBe('El patio');
    });

    it('should move songs to another record, and forget the one that is left without them', async () => {
        const screen = await render();
        await screen.choose([...MUSIC, song('Otra', '03 - Sé de un lugar.mp3'), song('Otra', '04 - Diálogo.mp3')]);
        const [patio, other] = store.drafts();
        const titles = () => store.drafts().map(({ album }) => album.songs.map(({ title }) => title));

        await screen.press('Revisar Otra');
        await screen.press('Mover Diálogo a otro disco');
        await screen.press('El patio');
        expect(titles()).toStrictEqual([['Abre la puerta', 'Luminosa mañana', 'Diálogo'], ['Sé de un lugar']]);

        // What was already sent stays as it is
        store.change(patio.key, { savedAs: 'patio' });
        store.moveSong(other.key, other.album.songs[0].key, patio.key);
        await screen.settle();
        expect(store.drafts()).toHaveLength(2);
        expect(screen.all('[aria-label^="Mover "]')).toHaveLength(0);
        store.change(patio.key, { savedAs: undefined });
        await screen.settle();

        await screen.press('Mover Sé de un lugar a otro disco');
        await screen.press('El patio');
        expect(titles()).toStrictEqual([['Abre la puerta', 'Luminosa mañana', 'Sé de un lugar', 'Diálogo']]);
        expect(screen.field('Título').value).toBe('El patio');
        expect(api.catalog.deleteFile).not.toHaveBeenCalled();
        expect(api.uploads.cancel).not.toHaveBeenCalled();
    });

    it('should keep the cover of the record that goes away when the other one has none', async () => {
        await store.add([song('Otra', '03 - Sé de un lugar.mp3'), ...MUSIC.slice(1, 3)]);
        const [other, patio] = store.drafts();

        store.moveSong(patio.key, patio.album.songs[0].key, other.key);
        expect(store.drafts()).toMatchObject([{ key: other.key, cover: { url: 'blob:cover' } }]);
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    });

    it('should stop what is halfway when it is discarded', async () => {
        const screen = await render();
        put.mockImplementation(() => new Promise(() => {}));
        await screen.choose(MUSIC.slice(0, 1));
        await vi.waitFor(() => expect(put).toHaveBeenCalled());
        await vi.waitFor(async () => {
            await screen.settle();
            expect(screen.text()).toContain('Ficheros subidos: 0 de 1');
        });

        await screen.press('Revisar El patio');
        await screen.press('Descartar');
        await screen.press('Descartar');
        await vi.waitFor(() => expect(api.uploads.cancel).toHaveBeenCalledWith('01 - Abre la puerta.mp3'));
        await vi.waitFor(() => expect(store.progress()).toBeUndefined());
    });

    it('should upload the original of a cover once', async () => {
        const file = new File(['z'], 'big.png', { type: 'image/png' });

        await expect(store.uploadCover(file, 'El patio')).resolves.toBe('big.png');
        await expect(store.uploadCover(file, 'El patio')).resolves.toBe('big.png');
        expect(api.uploads.create).toHaveBeenCalledOnce();
    });
});
