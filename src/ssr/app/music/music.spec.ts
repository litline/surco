import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RedirectCommand, Router, RouterStateSnapshot } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { ADA_ME, getApi, getPeople, getSong, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getPlayer } from '@mocks/audio.mock';
import { getScreen } from '@mocks/screen.mock';

import { Album, ArtistDetail, Filters, Me } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../device/device.store';
import { ICollection } from '../device/interfaces/device.interface';
import { PlayerStore } from '../player/player.store';

import { AlbumPage } from './album/album';
import { Albums } from './albums/albums';
import { ArtistPage } from './artist/artist';
import { Artists } from './artists/artists';
import { Explore } from './explore/explore';
import { Home } from './home/home';
import { albumsResolver, exploreResolver, homeResolver, searchResolver } from './music.resolvers';
import { ARTISTS_PAGE, MusicStore } from './music.store';
import { Search } from './search/search';
import { ViewPage } from './view/view';

const LISTENER: Me = { ...ADA_ME, permissions: ['use'] };
const down = Object.assign(new Error('down'), { status: 503 });
const gone = Object.assign(new Error('no'), { status: 404 });

describe('music', () => {
    const api = getApi();
    const record: Album = { ...PATIO, publishedAt: '2026-12-01T10:00:00.000Z', coverId: 'cover' };
    let player: ReturnType<typeof getPlayer>;
    let music: MusicStore;

    const render = async (component: Type<unknown>) => {
        const screen = getScreen(TestBed.createComponent(component));
        await screen.settle();

        return screen;
    };
    const enter = async (me = ADA_ME) => {
        api.me.mockResolvedValue(me);
        await TestBed.inject(SessionStore).refresh();
    };

    beforeEach(() => {
        player = getPlayer();
        TestBed.configureTestingModule({
            providers: [
                provideAppTesting(api, [
                    {
                        path: 'explore/songs',
                        component: Explore,
                        resolve: { songs: exploreResolver },
                        runGuardsAndResolvers: 'always',
                    },
                    {
                        path: 'search',
                        component: Search,
                        resolve: { found: searchResolver },
                        runGuardsAndResolvers: 'always',
                    },
                    { path: '**', children: [] },
                ]),
                { provide: PlayerStore, useValue: player },
            ],
        });
        music = TestBed.inject(MusicStore);
    });
    afterEach(() => document.body.replaceChildren());

    describe('home', () => {
        it('should show what was chosen, what was heard and what is new', async () => {
            api.home.mockResolvedValue({
                views: [{ id: 'pop', name: 'Pop', tracks: 1 }],
                habits: [{ id: 'repeat', tracks: 6 }],
                recent: [record],
                latest: [record, { ...record, id: 'two', title: 'Hijos del agobio' }],
            });
            await music.home.load();
            const screen = await render(Home);

            expect(screen.all('ll-shelf h2').map((one) => one.textContent)).toStrictEqual([
                'Destacado',
                'Para ti',
                'Lo último que has escuchado',
                'Recién publicado',
            ]);
            expect(screen.text()).toContain('1 canción');
            const [view, habit, album] = screen.all<HTMLAnchorElement>('a[ll-cover-tile]');
            expect(view.pathname).toBe('/views/pop');
            expect(habit.pathname).toBe('/mine/repeat');
            expect(habit.textContent).toContain('Lo que más pones');
            expect(album.pathname).toBe('/albums/patio');
            expect(screen.all<HTMLImageElement>('img')[0].src).toContain('/api/covers/cover/large');
        });

        it('should say why there is nothing', async () => {
            api.home.mockResolvedValue({ views: [], habits: [], recent: [], latest: [] });
            await music.home.load();
            const screen = await render(Home);
            expect(screen.text()).toContain('aparecerá aquí');
            await enter();
            await screen.settle();
            expect(screen.text()).toContain('publica el primero');

            api.home.mockRejectedValue(down);
            await music.home.load();
            await screen.settle();
            expect(screen.text()).toContain('Algo ha fallado');
        });
    });

    it('should show without network what this device keeps, and where it is', async () => {
        await enter(LISTENER);
        const kept = { id: 'album:patio', kind: 'album', detail: { ...PATIO, title: 'As it was' } } as unknown as ICollection;
        vi.spyOn(TestBed.inject(DeviceStore), 'find').mockImplementation((id) => (id === kept.id ? kept : undefined));
        const go = () =>
            TestBed.runInInjectionContext(() => homeResolver({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
        api.home.mockResolvedValue({ views: [], habits: [], recent: [], latest: [] });
        await expect(go()).resolves.toBe(true);

        // Surco is down, and nobody has noticed it yet
        api.albums.get.mockRejectedValue(down);
        await music.album.load('patio');
        expect(music.album.data()?.title).toBe('As it was');
        api.albums.get.mockRejectedValue(gone);
        await music.album.load('patio');
        expect(music.album.problem()).toBe('missing');

        window.dispatchEvent(new Event('offline'));
        api.albums.get.mockClear();
        await music.album.load('patio');
        expect(music.album.data()?.title).toBe('As it was');
        expect(api.albums.get).not.toHaveBeenCalled();
        expect(String((go() as unknown as RedirectCommand).redirectTo)).toBe('/downloads');

        api.albums.list.mockRejectedValue(down);
        await music.albums.load();
        const screen = await render(Albums);
        expect(screen.text()).toContain('Esto necesita conexión');
        expect(screen.all<HTMLAnchorElement>('.surco-empty a')[0].pathname).toBe('/downloads');
    });

    it('should show every record', async () => {
        api.albums.list.mockResolvedValue([record]);
        await enter(LISTENER);
        await TestBed.runInInjectionContext(() =>
            albumsResolver({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
        );
        const screen = await render(Albums);
        expect(screen.text()).toContain('Triana');

        api.albums.list.mockResolvedValue([]);
        await music.albums.load();
        await screen.settle();
        expect(screen.text()).toContain('Todavía no hay discos');
    });

    it('should ask for nothing until somebody enters', async () => {
        await TestBed.runInInjectionContext(() =>
            albumsResolver({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot),
        );
        expect(api.albums.list).not.toHaveBeenCalled();
    });

    describe('a record', () => {
        const load = async () => {
            const [one, two] = PATIO.songs;
            api.albums.get.mockResolvedValue({
                ...{ ...record, credits: 'Gonzalo', license: 'CC' },
                songs: [one, { ...two, disc: 2, artists: [...two.artists, { id: 'smash', name: 'Smash' }] }],
            });
            await music.album.load('patio');

            return render(AlbumPage);
        };

        it('should show its discs, and who plays each song', async () => {
            const screen = await load();

            expect(screen.text()).toContain('1975 · 2 canciones · 13:51');
            expect(screen.text()).toContain('Disco 2');
            expect(screen.all('li[ll-track]').map((one) => one.querySelector('[llTrackLine]')!.textContent!.trim())).toStrictEqual([
                '',
                'Triana, Smash',
            ]);
            expect(screen.text()).toContain('Gonzalo');
            expect(screen.text()).not.toContain('Editar');
        });

        it('should play all of it, also from one of its songs', async () => {
            const screen = await load();
            const [play] = screen.all('app-play-buttons button');
            play.click();
            await screen.settle();
            const [songs] = player.play.mock.calls[0];
            expect(songs).toMatchObject([
                { id: 'one', album: { id: 'patio', title: 'El patio', coverId: 'cover' } },
                { id: 'two' },
            ]);
            expect(play.textContent).toContain('Pausar');
            play.click();
            expect(player.playing()).toBe(false);

            screen.all('li[ll-track]')[1].querySelector<HTMLButtonElement>('button')!.click();
            await screen.settle();
            expect(player.play).toHaveBeenLastCalledWith(songs, 1);
            screen.all('li[ll-track]')[1].querySelector<HTMLButtonElement>('button')!.click();
            expect(player.toggle).toHaveBeenCalledTimes(2);
            await screen.press('Escuchar en cualquier orden');
            expect(player.playShuffled).toHaveBeenCalledWith(songs);
        });

        it('should put a song in the queue', async () => {
            const screen = await load();
            await screen.press('Opciones de Luminosa mañana');
            screen.all('ll-menu button')[1].dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await screen.settle();
            expect(player.add).toHaveBeenCalledWith([expect.objectContaining({ id: 'two' })], 'last');
        });

        it('should say that it is not there', async () => {
            api.albums.get.mockRejectedValue(gone);
            await music.album.load('patio');
            expect((await render(AlbumPage)).text()).toContain('Esto ya no está aquí');
        });
    });

    describe('artists', () => {
        const triana: ArtistDetail = {
            ...{ id: 'triana', name: 'Triana', albums: 1, tracks: 3 },
            records: [record],
            appearsOn: [{ ...record, id: 'other', title: 'Varios' }],
            with: [{ id: 'smash', name: 'Smash' }],
            ...{ names: [], also: [], groups: [], members: [], similar: [], top: { songs: [], popular: false } },
        };
        const person = (name: string) => ({ id: name.toLowerCase(), name, albums: 1, tracks: 1 });

        it('should show everybody', async () => {
            api.artists.list.mockResolvedValue([triana]);
            await music.artists.load();
            const screen = await render(Artists);
            expect(screen.text()).toContain('3 canciones');
            expect(screen.all<HTMLAnchorElement>('a[ll-cover-tile]')[0].pathname).toBe('/artists/triana');
            api.artists.list.mockResolvedValue([]);
            await music.artists.load();
            await screen.settle();
            expect(screen.text()).toContain('Todavía no hay artistas');
        });

        it('should begin with some of them, and bring the others by parts', async () => {
            const part = (from: number, count: number) =>
                Array.from({ length: count }, (_, index) => person(`Artist ${from + index}`));
            const empty = { yours: [], rising: [], popular: [], fresh: [] };
            api.artists.highlights.mockResolvedValue({ ...empty, yours: [triana], fresh: [person('Smash'), triana] });
            api.artists.list.mockResolvedValue(part(0, ARTISTS_PAGE));
            await Promise.all([music.highlights.load(), music.artists.load()]);
            const screen = await render(Artists);
            const count = () => screen.all('.surco-tiles a').length;

            expect(screen.all('h2').map((one) => one.textContent!.trim())).toStrictEqual([
                ...['Los que más escuchas', 'Con música nueva', 'Todos, de la A a la Z'],
            ]);
            expect(api.artists.list).toHaveBeenCalledWith({ limit: ARTISTS_PAGE });
            expect(count()).toBe(ARTISTS_PAGE);

            // Without an answer, it can be asked again
            api.artists.list.mockRejectedValueOnce(down);
            await music.moreArtists();
            api.artists.list.mockClear();
            api.artists.list.mockResolvedValue(part(ARTISTS_PAGE, 2));
            await Promise.all([music.moreArtists(), music.moreArtists()]);
            await screen.settle();
            expect(api.artists.list).toHaveBeenCalledExactlyOnceWith({
                ...{ limit: ARTISTS_PAGE, after: `artist ${ARTISTS_PAGE - 1}` },
            });
            expect(count()).toBe(ARTISTS_PAGE + 2);
            expect(screen.all('li[aria-hidden]')).toHaveLength(0);
            await music.moreArtists();
            expect(api.artists.list).toHaveBeenCalledTimes(1);

            // Going back, everything is still there. With another beginning, it begins again
            api.artists.list.mockResolvedValue(part(0, ARTISTS_PAGE));
            await music.artists.load();
            await screen.settle();
            expect(count()).toBe(ARTISTS_PAGE + 2);
            api.artists.list.mockResolvedValue(part(1, ARTISTS_PAGE));
            await music.artists.load();
            await screen.settle();
            expect(count()).toBe(ARTISTS_PAGE);
        });

        it('should show one, with whom it plays, and play everything', async () => {
            api.artists.get.mockResolvedValue(triana);
            await music.artist.load('triana');
            const screen = await render(ArtistPage);

            expect(screen.text()).toContain('1 disco · 3 canciones');
            expect(screen.text()).toContain('Aparece en');
            const crossing = screen.all<HTMLAnchorElement>('a').find((one) => one.textContent!.includes('Smash'))!;
            expect(crossing.search).toBe('?artists=triana&artists=smash');
            expect(screen.text()).not.toContain('Poner foto');

            // Nobody has listened to it, and it has nothing to begin with
            expect(screen.text()).not.toContain('Populares');
            expect(screen.text()).not.toContain('oyentes');
        });

        it('should begin with its songs, and go on with all of them', async () => {
            const songs = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => getSong(id));
            const artist = { ...triana, listeners: 12, top: { songs, popular: true }, similar: [person('Smash')] };
            api.artists.get.mockResolvedValue(artist);
            await music.artist.load('triana');
            const screen = await render(ArtistPage);
            const rows = () => screen.all('li[ll-track]').length;

            expect(screen.text()).toContain('12 oyentes al mes · 1 disco · 3 canciones');
            expect(screen.text()).toContain('Populares');
            expect(screen.text()).toContain('Artistas parecidos');
            expect(rows()).toBe(5);
            await screen.press('Ver más');
            expect(rows()).toBe(6);

            api.songs.list.mockResolvedValue({ songs: [...songs, getSong('g')], more: false });
            // Each song has its own button with the same name
            screen.all('app-play-buttons button')[0].click();
            await screen.settle();
            expect(player.play).toHaveBeenCalledWith(songs);
            const everything = await vi.mocked(player.complete).mock.calls.at(-1)![0]();
            expect(api.songs.list).toHaveBeenCalledWith({ artists: ['triana'] }, 'released');
            expect(everything).toHaveLength(7);
            api.songs.list.mockRejectedValue(down);
            await expect(vi.mocked(player.complete).mock.calls.at(-1)![0]()).resolves.toStrictEqual([]);

            // Another one is the same screen: nothing is open in it
            api.artists.get.mockResolvedValue({ ...artist, id: 'smash', top: { songs, popular: false } });
            await music.artist.load('smash');
            await screen.settle();
            expect(rows()).toBe(5);
            expect(screen.text()).toContain('Para empezar');
        });

        it('should choose among its records', async () => {
            const records = Array.from({ length: 14 }, (_, index) => ({ ...record, id: `r${index}`, title: `Record ${index}` }));
            const single = { ...record, id: 'single', title: 'Suelta', type: 'single' as const };
            api.artists.get.mockResolvedValue({ ...triana, records: [...records, single] });
            await music.artist.load('triana');
            const screen = await render(ArtistPage);
            const count = () => screen.all('.surco-tiles a').length;

            expect(count()).toBe(12);
            await screen.press('Ver los 15 discos');
            expect(count()).toBe(15);
            await screen.press('Sencillos y EP');
            expect(count()).toBe(1);
            expect(screen.text()).toContain('1975 · Sencillo');
            expect(screen.text()).not.toContain('Recopilatorios');
            await screen.press('Todo');
            expect(count()).toBe(12);
        });

        it('should show who else it is, and its groups', async () => {
            api.artists.get.mockResolvedValue({
                ...triana,
                names: ['Trianá', 'Los Triana'],
                also: [
                    { ...person('Kiki'), records: [{ ...record, id: 'semillas', title: 'Semillas' }] },
                    { ...person('Mudo'), records: [] },
                ],
                groups: [person('CPV')],
                members: [person('Jesús')],
            });
            await music.artist.load('triana');
            const screen = await render(ArtistPage);

            expect(screen.text()).toContain('También escrito Trianá, Los Triana');
            expect(screen.all('h2').map((one) => one.textContent!.trim())).toStrictEqual([
                ...['Discografía', 'También es', 'Como Kiki', 'Forma parte de', 'Componentes', 'Aparece en', 'Canciones junto a'],
            ]);
            const links = screen.all<HTMLAnchorElement>('a');
            expect(links.find((one) => one.textContent!.includes('CPV'))!.pathname).toBe('/artists/cpv');
            expect(links.find((one) => one.textContent!.includes('Todas sus canciones juntas'))!.search).toBe(
                '?artists=triana&everyName=true',
            );
            expect(screen.text()).not.toContain('Nombres y grupos');
        });

        it('should let the curators say who is who', async () => {
            await enter();
            api.artists.get.mockResolvedValue(triana);
            api.catalog.vocabulary.mockResolvedValue({
                suggestions: false,
                ...{ artists: ['Triana', 'Kiki', 'Smash', 'Los Triana'], aliases: [], people: getPeople('Triana', 'Kiki', 'Smash', 'Los Triana'), genres: [], moods: [], tags: [] },
            });
            api.catalog.artist.mockResolvedValue({
                ...{ id: 'triana', name: 'Triana', names: ['Trianá'], also: [], groups: [], members: [], records: [] },
            });
            await music.artist.load('triana');
            const screen = await render(ArtistPage);

            await screen.press('Más opciones');
            await screen.press('Nombres y grupos');
            await screen.pick('También es', 'kik');
            // Only the ones that there are
            await screen.write('Forma parte de', 'Nadie');
            expect(screen.all('ll-option')).toHaveLength(0);
            await screen.pick('Forma parte de', 'sma');
            expect(screen.text()).not.toContain('no se puede deshacer');
            await screen.pick('Otras formas de escribirlo', 'los tri');
            expect(screen.text()).toContain('Ya es un artista: Los Triana');

            const code = (one: string) => Object.assign(new Error(), { status: 409, code: one });
            api.catalog.setNames.mockRejectedValueOnce(code('NAME_IN_USE'));
            await screen.press('Juntar y guardar');
            expect(screen.text()).toContain('Ese nombre ya es de otro artista');
            api.catalog.setNames.mockResolvedValue({} as never);
            api.artists.get.mockClear();
            await screen.press('Juntar y guardar');
            expect(api.catalog.setNames).toHaveBeenLastCalledWith('triana', {
                ...{ names: ['Trianá', 'Los Triana'], detail: '', also: [{ id: 'kiki' }], groups: [{ id: 'smash' }], members: [], join: true },
            });
            await vi.waitFor(() => expect(api.artists.get).toHaveBeenCalledWith('triana'));
        });

        it('should let the curators tell apart two that were together', async () => {
            await enter();
            const record = { released: '1975', genres: ['Rock'], own: true, artist: 'Triana' };
            api.artists.get.mockResolvedValue({ ...triana, detail: 'Sevilla', appearsOn: [...triana.records, ...triana.appearsOn] });
            api.catalog.vocabulary.mockResolvedValue({
                suggestions: false,
                ...{ artists: [], aliases: [], people: getPeople('Triana', { name: 'Triana', detail: 'Chile' }), genres: [], moods: [], tags: [] },
            });
            api.catalog.artist.mockResolvedValue({
                ...{ id: 'triana', name: 'Triana', names: [], also: [], groups: [], members: [] },
                records: [
                    { ...record, id: 'patio', title: 'El patio' },
                    { ...record, id: 'otro', title: 'Otro', own: false, artist: 'Smash' },
                ],
            });
            await music.artist.load('triana');
            const screen = await render(ArtistPage);
            expect(screen.text()).toContain('Sevilla');

            await screen.press('Más opciones');
            await screen.press('Separar discos');
            expect(screen.text()).toContain('En un disco de Smash');
            expect(screen.button('Separar').disabled).toBe(true);
            screen.all<HTMLInputElement>('app-split-dialog input[type=checkbox]')[1].click();
            await screen.settle();
            api.catalog.split.mockResolvedValue({ id: 'chile', name: 'Triana', detail: 'Chile' } as never);
            await screen.press('Separar 1');
            expect(api.catalog.split).toHaveBeenCalledWith('triana', { to: { id: 'triana-chile-' }, albums: ['otro'] });
            await vi.waitFor(() => expect(screen.text()).toContain('Discos que ahora son de Triana (Chile): 1'));

            await screen.press('Deshacer');
            expect(api.catalog.split).toHaveBeenLastCalledWith('chile', { to: { id: 'triana' }, albums: ['otro'] });

            // One more, with what is written
            await screen.press('Más opciones');
            await screen.press('Separar discos');
            screen.all<HTMLInputElement>('app-split-dialog input[type=radio]')[1].click();
            screen.all<HTMLInputElement>('app-split-dialog input[type=checkbox]')[0].click();
            await screen.settle();
            await screen.write('Qué distingue al otro', 'Lima');
            await screen.press('Separar 1');
            expect(api.catalog.split).toHaveBeenLastCalledWith('triana', { to: { name: 'Triana', detail: 'Lima' }, albums: ['patio'] });
        });

        it('should let the curators change the photo', async () => {
            await enter();
            api.artists.get.mockResolvedValue(triana);
            api.catalog.setPhoto.mockResolvedValue({} as never);
            await music.artist.load('triana');
            const screen = await render(ArtistPage);
            vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1, close: () => {} }));
            vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage: () => {} } as never);
            vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['x'])));
            vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementationOnce(function (this: HTMLInputElement) {
                Object.defineProperty(this, 'files', { value: [new File(['x'], 'a.png')] });
                this.dispatchEvent(new Event('change'));
            });
            await screen.press('Más opciones');
            await screen.press('Poner foto');
            await vi.waitFor(() =>
                expect(api.catalog.setPhoto).toHaveBeenCalledWith('triana', { small: 'eA==', large: 'eA==' }),
            );
            vi.unstubAllGlobals();
        });
    });

    it('should show a view, and say when there is more', async () => {
        api.songs.view.mockResolvedValue({
            ...{ id: 'pop', name: 'Pop', text: 'De siempre', tracks: 900 },
            songs: [getSong('one')],
            more: true,
        });
        await music.view.load('pop');
        const screen = await render(ViewPage);
        expect(screen.text()).toContain('De siempre');
        expect(screen.text()).toContain('900 canciones');
        expect(screen.text()).toContain('Se ven las 1 primeras');
        expect(screen.text()).not.toContain('Editar');
        await enter();
        await screen.settle();
        expect(screen.text()).toContain('Editar');
    });

    it('should look for what is written, and keep it in the address', async () => {
        await enter(LISTENER);
        api.search.mockResolvedValue({
            artists: [{ id: 'triana', name: 'Triana', albums: 1, tracks: 2 }],
            albums: [record],
            songs: [getSong('one')],
        });
        const harness = await RouterTestingHarness.create('/search');
        const screen = getScreen(harness.fixture);
        await screen.settle();
        expect(api.search).not.toHaveBeenCalled();

        await screen.write('Artistas, discos o canciones', ' triana ');
        await vi.waitFor(() => expect(TestBed.inject(Router).url).toBe('/search?q=triana'));
        await screen.settle();
        expect(api.search).toHaveBeenCalledWith('triana');
        expect(screen.all('h2').map((one) => one.textContent!.trim())).toStrictEqual(['Artistas', 'Discos', 'Canciones']);

        api.search.mockResolvedValue({ artists: [], albums: [], songs: [] });
        await screen.write('Artistas, discos o canciones', 'xyz');
        await vi.waitFor(() => expect(screen.text()).toContain('No hay nada con «xyz»'));
    });

    describe('explore', () => {
        const filters: Filters = {
            artists: ['Triana', 'Smash'].map((name) => ({ id: name.toLowerCase(), name })),
            types: ['album', 'ep'],
            genres: Array.from({ length: 20 }, (_, index) => `Género ${index}`),
            decades: [1960, 1970],
            moods: [],
            tags: ['directo'],
        };
        const open = async (url: string, me = LISTENER) => {
            await enter(me);
            api.songs.filters.mockResolvedValue({ ...filters, artists: [] });
            api.songs.artists.mockImplementation(async ({ q = '', ids }) =>
                filters.artists.filter(({ id, name }) => ids?.includes(id) ?? name.toLowerCase().includes(q)),
            );
            api.songs.list.mockResolvedValue({ songs: [getSong('one')], more: false });
            const harness = await RouterTestingHarness.create(url);
            const screen = getScreen(harness.fixture);
            await screen.settle();

            return screen;
        };
        const url = () => decodeURIComponent(TestBed.inject(Router).url);
        afterEach(() => vi.unstubAllGlobals());
        const FIRST = { limit: 50 };
        /** Says when the end of the list is seen */
        const seeRest = () => {
            let tell: IntersectionObserverCallback = () => {};
            vi.stubGlobal(
                'IntersectionObserver',
                class {
                    constructor(callback: IntersectionObserverCallback) {
                        tell = callback;
                    }
                    observe() {}
                    disconnect() {}
                },
            );

            return () => tell([{ isIntersecting: true } as IntersectionObserverEntry], {} as IntersectionObserver);
        };

        it('should find by what is chosen, which is in the address', async () => {
            const screen = await open('/explore/songs?artists=triana');
            expect(api.songs.list).toHaveBeenLastCalledWith({ artists: ['triana'] }, undefined, FIRST);
            expect(screen.all('ll-tag').map((one) => one.textContent!.trim())).toStrictEqual(['Trianaclose']);
            // Without moods there is nothing to choose
            expect(screen.text()).not.toContain('Estados de ánimo');

            await screen.press('Años 1960');
            await screen.press('Años 1970');
            expect(url()).toBe('/explore/songs?artists=triana&decades=1960&decades=1970');
            expect(api.songs.list).toHaveBeenLastCalledWith(
                { artists: ['triana'], decades: [1960, 1970] },
                undefined,
                FIRST,
            );
            await screen.press('Años 1960');
            expect(url()).toBe('/explore/songs?artists=triana&decades=1970');
            expect(screen.button('Años 1970').getAttribute('aria-pressed')).toBe('true');
            // They are asked for once, without the artists
            expect(api.songs.filters).toHaveBeenCalledOnce();
            expect(api.songs.filters).toHaveBeenCalledWith(false);

            expect(screen.text()).not.toContain('Género 19');
            await screen.press('Otros 4');
            expect(screen.text()).toContain('Género 19');

            const input = screen.all<HTMLInputElement>('input[llInput]')[0];
            input.focus();
            input.value = 'sma';
            input.dispatchEvent(new Event('input', { bubbles: true }));
            await vi.waitFor(() => expect(api.songs.artists).toHaveBeenLastCalledWith({ q: 'sma' }));
            await screen.settle();
            expect(screen.all('ll-option').map((one) => one.textContent!.trim())).toStrictEqual(['Smash']);
            screen.all('ll-option')[0].click();
            await screen.settle();
            expect(url()).toContain('artists=triana&artists=smash');
            expect(screen.text()).not.toContain('Guardar en Inicio');
            await screen.press('Quitar todo');
            expect(url()).toBe('/explore/songs');
        });

        it('should answer before the songs arrive, and keep what was pressed last', async () => {
            const screen = await open('/explore/songs');
            const list = () => screen.all('app-song-list')[0];
            const answers: ((title: string) => void)[] = [];
            // Nothing is still until the songs arrive
            const press = async (word: string) => {
                screen.button(word).click();
                await vi.waitFor(() => {
                    TestBed.tick();
                    expect(screen.button(word).getAttribute('aria-pressed')).toBe('true');
                });
            };
            api.songs.list.mockImplementation(
                () =>
                    new Promise((resolve) =>
                        answers.push((title) => resolve({ songs: [getSong(title, { title })], more: false })),
                    ),
            );

            await press('Años 1960');
            await vi.waitFor(() => expect(answers).toHaveLength(1));
            expect(list().getAttribute('aria-busy')).toBe('true');
            await press('Años 1970');
            await vi.waitFor(() => expect(answers).toHaveLength(2));
            expect(api.songs.list).toHaveBeenLastCalledWith({ decades: [1960, 1970] }, undefined, FIRST);

            // The first one arrives after the second one
            answers[1]('Las dos');
            await screen.settle();
            answers[0]('Solo una');
            await screen.settle();
            expect(url()).toBe('/explore/songs?decades=1960&decades=1970');
            expect(list().textContent).toContain('Las dos');
            expect(list().getAttribute('aria-busy')).toBe('false');
        });

        it('should draw a long list little by little, and play it whole', async () => {
            const screen = await open('/explore/songs');
            const songs = Array.from({ length: 100 }, (_, index) => getSong(`${index}`));
            api.songs.list.mockResolvedValue({ songs, more: false });
            await TestBed.inject(Router).navigateByUrl('/explore/songs?types=ep');
            await screen.settle();

            expect(screen.all('[ll-track]')).toHaveLength(40);
            expect(screen.text()).toContain('100 canciones');
            screen.all('.ll-track__play')[1].click();
            expect(player.play).toHaveBeenCalledWith(songs, 1);
        });

        it('should ask for the others when the end is near, and for all of them to play', async () => {
            const near = seeRest();
            const songs = Array.from({ length: 120 }, (_, index) => getSong(`${index}`));
            const screen = await open('/explore/songs');
            api.songs.list.mockImplementation(async (_filter, _order, { limit = 500, offset = 0 } = {}) => ({
                ...{ songs: songs.slice(offset, offset + limit), more: false },
                ...(limit < 500 && { total: songs.length }),
            }));
            await TestBed.inject(Router).navigateByUrl('/explore/songs?types=ep');
            await screen.settle();
            expect(screen.all('[ll-track]')).toHaveLength(40);
            expect(screen.text()).toContain('120 canciones');

            near();
            await screen.settle();
            expect(api.songs.list).toHaveBeenLastCalledWith({ types: ['ep'] }, undefined, { limit: 50, offset: 50 });
            expect(screen.all('[ll-track]')).toHaveLength(80);

            // It sounds with what is here
            screen.all('.ll-track__play')[60].click();
            expect(player.play).toHaveBeenCalledWith(songs.slice(0, 100), 60);
            const [[ask]] = player.complete.mock.calls;
            await expect(ask()).resolves.toStrictEqual(songs);
            expect(api.songs.list).toHaveBeenLastCalledWith({ types: ['ep'] }, undefined);
            await screen.settle();

            // Nothing is missing anymore
            const asked = api.songs.list.mock.calls.length;
            near();
            await screen.settle();
            expect(screen.all('[ll-track]')).toHaveLength(120);
            expect(api.songs.list).toHaveBeenCalledTimes(asked);
            screen.all('app-play-buttons button')[1].click();
            expect(player.playShuffled).toHaveBeenCalledWith(songs);
            expect(player.complete).toHaveBeenCalledOnce();
        });

        it('should stay as it is when the others do not arrive', async () => {
            const near = seeRest();
            const songs = Array.from({ length: 50 }, (_, index) => getSong(`${index}`));
            const screen = await open('/explore/songs');
            api.songs.list.mockResolvedValue({ songs, total: 60, more: false });
            await TestBed.inject(Router).navigateByUrl('/explore/songs?types=ep');
            await screen.settle();
            api.songs.list.mockRejectedValue(down);

            screen.all('app-play-buttons button')[0].click();
            await expect(player.complete.mock.calls[0][0]()).resolves.toStrictEqual([]);
            near();
            await screen.settle();
            expect(screen.all('[ll-track]')).toHaveLength(50);
            expect(screen.text()).toContain('60 canciones');
        });

        it('should count every name of a person', async () => {
            const screen = await open('/explore/songs?artists=triana');
            expect(screen.text()).not.toContain('También como');
            const [triana, smash] = filters.artists;
            const known = [{ ...triana, also: ['Kiki Sound'], names: ['Trianá'] }, smash];
            api.songs.artists.mockImplementation(async ({ ids }) => known.filter(({ id }) => ids?.includes(id)));
            await music.chosen.load(['triana']);
            await screen.settle();

            await screen.press('También como Kiki Sound');
            expect(url()).toBe('/explore/songs?artists=triana&everyName=true');
            expect(api.songs.list).toHaveBeenLastCalledWith({ artists: ['triana'], everyName: true }, undefined, FIRST);
            await screen.press('También como Kiki Sound');
            expect(url()).toBe('/explore/songs?artists=triana');

            await TestBed.inject(Router).navigateByUrl('/explore/songs?artists=smash&everyName=true');
            await screen.settle();
            expect(screen.button('Con todos sus nombres').getAttribute('aria-pressed')).toBe('true');
        });

        it('should let a curator keep it in the first screen', async () => {
            const screen = await open('/explore/songs?genres=Género 1&order=title', ADA_ME);
            api.views.create.mockRejectedValueOnce(Object.assign(new Error(), { status: 409, code: 'VIEW_EXISTS' }));
            await screen.press('Guardar en Inicio');
            await screen.write('Nombre', 'Pop');
            await screen.press('Guardar');
            expect(screen.text()).toContain('Ya hay una vista con ese nombre');
            expect(api.views.create).toHaveBeenCalledWith({
                ...{ name: 'Pop', text: '', order: 'title', limit: 0 },
                filter: { genres: ['Género 1'] },
            });
            api.views.create.mockResolvedValue({} as never);
            api.views.list.mockResolvedValue([]);
            await screen.press('Guardar');
            await vi.waitFor(() => expect(url()).toBe('/catalog/views'));
        });

        it('should let a curator choose again the songs of a view', async () => {
            const screen = await open('/explore/songs?genres=Género 1&view=pop', ADA_ME);
            api.views.update.mockResolvedValue({} as never);
            await screen.press('Género 2');
            await screen.press('Guardar estas canciones');
            expect(api.views.update).toHaveBeenCalledWith('pop', {
                filter: { genres: ['Género 1', 'Género 2'] },
                order: 'published',
            });
            expect(url()).toBe('/catalog/views');
        });

        it('should say that nothing meets it', async () => {
            const screen = await open('/explore/songs');
            api.songs.list.mockResolvedValue({ songs: [], more: false });
            await TestBed.inject(Router).navigateByUrl('/explore/songs?types=ep');
            await screen.settle();
            expect(screen.text()).toContain('Ninguna canción cumple todo eso');
        });

        it('should let a curator keep a ranking without choosing anything', async () => {
            const screen = await open('/explore/songs', ADA_ME);
            expect(screen.text()).not.toContain('Guardar en Inicio');
            api.songs.list.mockResolvedValue({ songs: [], more: false });
            await TestBed.inject(Router).navigateByUrl('/explore/songs?order=popular');
            await screen.settle();
            expect(api.songs.list).toHaveBeenLastCalledWith({}, 'popular', FIRST);
            expect(screen.text()).toContain('Todavía no lo ha escuchado bastante gente');
            await screen.press('Guardar en Inicio');
            await screen.write('Nombre', 'Populares');
            api.views.create.mockResolvedValue({} as never);
            api.views.list.mockResolvedValue([]);
            await screen.press('Guardar');
            const view = { name: 'Populares', text: '', filter: {}, order: 'popular', limit: 50 };
            expect(api.views.create).toHaveBeenLastCalledWith(view);
        });
    });
});
