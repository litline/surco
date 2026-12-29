import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { ADA_ME, getApi, getSong } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getPlayer } from '@mocks/audio.mock';
import { getDeviceParts } from '@mocks/device.mock';
import { getScreen } from '@mocks/screen.mock';

import { List } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { DEVICE_PARTS } from '../device/device.store';
import { DownloadsStore } from '../device/downloads.store';
import { Explore } from '../music/explore/explore';
import { exploreResolver } from '../music/music.resolvers';
import { PlayerStore } from '../player/player.store';

import { ListPage } from './list/list';
import { MinePage } from './mine/mine';
import { listResolver, mineResolver } from './mine.resolvers';
import { MineStore } from './mine.store';

const RUN: List = { id: 'run', name: 'Para correr', tracks: 2, updatedAt: '2026-12-01T10:00:00.000Z' };
const SEVENTIES: List = { ...RUN, id: 'old', name: 'Los setenta', filter: { decades: [1970] }, order: 'released' };
const ONE = getSong('one', { title: 'Abre la puerta' });
const TWO = getSong('two', { title: 'Luminosa mañana' });
const down = Object.assign(new Error('down'), { status: 503 });

describe('mine', () => {
    const api = getApi();
    let mine: MineStore;
    let follow: ReturnType<typeof vi.spyOn>;

    const enter = async () => {
        api.me.mockResolvedValue({ ...ADA_ME, permissions: ['use'] });
        await TestBed.inject(SessionStore).refresh();
    };
    const leave = async () => {
        api.me.mockRejectedValue(down);
        vi.spyOn(TestBed.inject(SessionStore), 'offline').mockReturnValue(true);
    };
    const open = async (url: string) => {
        const harness = await RouterTestingHarness.create(url);
        const screen = getScreen(harness.fixture);
        await screen.settle();

        return screen;
    };
    const titles = () => [...document.querySelectorAll('.ll-track__name')].map((one) => one.textContent!.trim());

    beforeEach(async () => {
        vi.clearAllMocks();
        localStorage.clear();
        TestBed.configureTestingModule({
            providers: [
                provideAppTesting(api, [
                    { path: 'mine', component: MinePage, resolve: { mine: mineResolver } },
                    { path: 'mine/:id', component: ListPage, resolve: { mine: mineResolver, list: listResolver } },
                    { path: 'explore/songs', component: Explore, resolve: { songs: exploreResolver } },
                    { path: '**', children: [] },
                ]),
                { provide: PlayerStore, useValue: getPlayer() },
                { provide: DEVICE_PARTS, useValue: getDeviceParts().parts },
            ],
        });
        api.mine.get.mockResolvedValue({ favorites: ['one'], lists: [RUN, SEVENTIES] });
        api.mine.favorites.mockResolvedValue({ songs: [ONE], more: false });
        api.mine.list.mockResolvedValue({ ...RUN, songs: [ONE, TWO], more: false });
        await enter();
        mine = TestBed.inject(MineStore);
        follow = vi.spyOn(TestBed.inject(DownloadsStore), 'follow').mockResolvedValue(undefined);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    describe('what this person has', () => {
        it('should ask for nothing before entering', async () => {
            vi.spyOn(TestBed.inject(SessionStore), 'state').mockReturnValue('anonymous');
            await mine.load();

            expect(api.mine.get).not.toHaveBeenCalled();
            expect(mine.missing()).toBe(true);
        });

        it('should show a heart at once and tell the server', async () => {
            await mine.load();
            let write = () => {};
            api.mine.setFavorite.mockReturnValue(new Promise<void>((resolve) => (write = resolve)));
            const liking = mine.toggleFavorite(TWO);

            expect(mine.isFavorite('two')).toBe(true);
            write();
            await liking;
            expect(api.mine.setFavorite).toHaveBeenCalledWith('two', true);
            expect(mine.favorites()).toBe(2);
            // What is downloaded follows them
            expect(follow).toHaveBeenCalledWith('favorites');
        });

        it('should take the heart back when it could not be written', async () => {
            await mine.load();
            api.mine.setFavorite.mockRejectedValue(down);
            await mine.toggleFavorite(ONE);

            expect(mine.isFavorite('one')).toBe(true);
            expect(follow).not.toHaveBeenCalled();
        });

        it('should remember it without network, and not write', async () => {
            await mine.load();
            await leave();
            TestBed.inject(SessionStore);
            api.mine.get.mockRejectedValue(down);
            await mine.load();

            expect(mine.lists().map(({ id }) => id)).toStrictEqual(['run', 'old']);
            await mine.toggleFavorite(TWO);
            expect(api.mine.setFavorite).not.toHaveBeenCalled();
            expect(mine.isFavorite('two')).toBe(false);
        });

        it('should read what the device remembers of this person, and of nobody else', async () => {
            localStorage.setItem('surco-mine-ada', JSON.stringify({ favorites: ['kept'], lists: [] }));
            localStorage.setItem('surco-mine-bob', JSON.stringify({ favorites: ['other'], lists: [] }));
            api.mine.get.mockRejectedValue(down);
            await mine.load();

            expect(mine.isFavorite('kept')).toBe(true);
            expect(mine.isFavorite('other')).toBe(false);
        });

        it('should not say that a list was made when its songs could not enter', async () => {
            api.mine.create.mockResolvedValue({ ...RUN, id: 'new' });
            api.mine.add.mockRejectedValue(Object.assign(new Error('full'), { status: 409, code: 'LIST_FULL' }));

            expect(await mine.create({ name: 'New' }, [ONE])).toBeUndefined();
            TestBed.tick();
            await new Promise((resolve) => setTimeout(resolve));
            expect(document.body.textContent).toContain('no puede tener más de 1000');
        });

        it('should follow a list only when it changed', async () => {
            api.mine.add.mockResolvedValueOnce({ added: 0 }).mockResolvedValueOnce({ added: 1 });
            await mine.add('run', [ONE]);
            expect(follow).not.toHaveBeenCalled();
            await mine.add('run', [TWO]);
            expect(follow).toHaveBeenCalledWith('run');
        });
    });

    describe('its screen', () => {
        it('should show the favourites and the lists', async () => {
            const { text, all } = await open('/mine');

            expect(text()).toContain('Favoritos 1 canción');
            expect(text()).toContain('Para correr 2 canciones');
            expect(text()).toContain('Los setenta Se llena sola');
            expect(all<HTMLAnchorElement>('.row').map((row) => row.getAttribute('href'))).toStrictEqual([
                '/mine/favorites',
                '/mine/run',
                '/mine/old',
            ]);
        });

        it('should say how to begin', async () => {
            api.mine.get.mockResolvedValue({ favorites: [], lists: [] });
            const { text } = await open('/mine');

            expect(text()).toContain('Haz tus listas');
        });

        it('should say that it could not be loaded', async () => {
            api.mine.get.mockRejectedValue(down);
            const { all } = await open('/mine');

            expect(all('app-nothing')).toHaveLength(1);
        });

        it('should make a list and open it', async () => {
            const { press, write } = await open('/mine');
            api.mine.create.mockResolvedValue({ ...RUN, id: 'new', name: 'Domingo' });
            await press('Nueva lista');
            await write('Nombre', 'Domingo');
            await press('Guardar');

            expect(api.mine.create).toHaveBeenCalledWith({ name: 'Domingo', filter: undefined });
            expect(TestBed.inject(Router).url).toBe('/mine/new');
        });

        it('should not offer to write without network', async () => {
            await mine.load();
            await leave();
            const { button } = await open('/mine');

            expect(() => button('Nueva lista')).toThrow();
        });
    });

    describe('a list', () => {
        it('should take away at once a favourite that is not one any more', async () => {
            api.mine.setFavorite.mockResolvedValue(undefined);
            const { settle, text } = await open('/mine/favorites');
            expect(titles()).toStrictEqual(['Abre la puerta']);

            await mine.toggleFavorite(ONE);
            await settle();
            expect(titles()).toStrictEqual([]);
            expect(text()).toContain('Pulsa el corazón');
        });

        it('should take a song away, and bring it back when it could not be', async () => {
            const { press } = await open('/mine/run');
            await press('Ordenar y quitar');
            api.mine.remove.mockRejectedValueOnce(down).mockResolvedValue(undefined);

            await press('Quitar Abre la puerta de la lista');
            expect(titles()).toStrictEqual(['Abre la puerta', 'Luminosa mañana']);
            await press('Quitar Abre la puerta de la lista');
            expect(titles()).toStrictEqual(['Luminosa mañana']);
            expect(api.mine.remove).toHaveBeenLastCalledWith('run', 'one');
        });

        it('should order its songs with the keyboard', async () => {
            const { press, all, settle } = await open('/mine/run');
            await press('Ordenar y quitar');
            api.mine.sort.mockResolvedValue(undefined);
            const handle = all('[llReorderHandle], .ll-reorder__handle')[0];
            for (const key of [' ', 'ArrowDown', ' ']) {
                handle.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
                await settle();
            }

            expect(api.mine.sort).toHaveBeenCalledWith('run', ['two', 'one']);
            expect(titles()).toStrictEqual(['Luminosa mañana', 'Abre la puerta']);
        });

        it('should change its name', async () => {
            const { press, write, text } = await open('/mine/run');
            api.mine.update.mockResolvedValue(RUN);
            api.mine.get.mockResolvedValue({ favorites: [], lists: [{ ...RUN, name: 'Para andar' }] });
            await press('Opciones de Para correr');
            await press('Cambiar nombre');
            await write('Nombre', 'Para andar');
            await press('Guardar');

            expect(api.mine.update).toHaveBeenCalledWith('run', { name: 'Para andar' });
            expect(text()).toContain('Para andar');
        });

        it('should ask before deleting it', async () => {
            const { press } = await open('/mine/run');
            api.mine.delete.mockResolvedValue(undefined);
            await press('Opciones de Para correr');
            await press('Borrar');
            expect(api.mine.delete).not.toHaveBeenCalled();
            await press('Borrar');

            expect(api.mine.delete).toHaveBeenCalledWith('run');
            expect(TestBed.inject(Router).url).toBe('/mine');
        });

        it('should not let order the ones that fill by themselves', async () => {
            api.mine.list.mockResolvedValue({ ...SEVENTIES, songs: [ONE], more: true });
            const { button, text } = await open('/mine/old');

            expect(text()).toContain('Se llena sola');
            expect(text()).toContain('Se ven las 1 primeras');
            expect(() => button('Ordenar y quitar')).toThrow();
        });

        it('should show what comes from what this person listens to, with nothing to change', async () => {
            api.mine.habit.mockResolvedValue({ songs: [ONE, TWO], more: false });
            const { text, all, settle } = await open('/mine/forgotten');
            expect(api.mine.habit).toHaveBeenCalledWith('forgotten');
            expect(text()).toContain('Olvidadas');
            expect(text()).toContain('hace tiempo que no suenan');
            expect(text()).toContain('Se llena sola');
            expect(text()).toContain('2 canciones');
            expect(all('[aria-label^="Opciones de Olvidadas"]')).toHaveLength(0);
            expect(TestBed.inject(DownloadsStore).nameOf({ kind: 'list', detail: { id: 'repeat' } as never })).toBe(
                'Lo que más pones',
            );

            api.mine.habit.mockResolvedValue({ songs: [], more: false });
            await TestBed.inject(Router).navigateByUrl('/mine/repeat');
            await settle();
            expect(text()).toContain('se llenará sola');
        });

        it('should say that one of somebody else does not exist', async () => {
            api.mine.list.mockRejectedValue(Object.assign(new Error('no'), { status: 404 }));
            const { all } = await open('/mine/other');

            expect(all('app-nothing')).toHaveLength(1);
        });
    });

    describe('from a song', () => {
        it('should put it in a list that there is', async () => {
            const { press, all, settle, text } = await open('/mine/favorites');
            api.mine.add.mockResolvedValue({ added: 0 });
            await press('Opciones de Abre la puerta');
            await press('Añadir a una lista');
            // The ones that fill by themselves are not there
            const lists = all('ll-nav-list button');
            expect(lists).toHaveLength(1);
            lists[0].click();
            await settle();

            expect(api.mine.add).toHaveBeenCalledWith('run', ['one']);
            expect(text()).toContain('Ya estaba en «Para correr».');
        });

        it('should put it in a new one', async () => {
            const { press, write, text } = await open('/mine/favorites');
            api.mine.create.mockResolvedValue({ ...RUN, id: 'new', name: 'Domingo' });
            api.mine.add.mockResolvedValue({ added: 1 });
            await press('Opciones de Abre la puerta');
            await press('Añadir a una lista');
            await write('Nueva lista', 'Domingo');
            await press('Crear');

            expect(api.mine.add).toHaveBeenCalledWith('new', ['one']);
            expect(text()).toContain('Añadido a «Domingo».');
        });
    });

    it('should keep what was chosen as a list that fills by itself', async () => {
        await mine.load();
        api.songs.filters.mockResolvedValue({ artists: [], types: [], genres: ['Rock'], decades: [], moods: [], tags: [] });
        api.songs.list.mockResolvedValue({ songs: [ONE], more: false });
        const { press, write } = await open('/explore/songs?genres=Rock');
        api.mine.create.mockResolvedValue({ ...SEVENTIES, id: 'rock' });
        await press('Guardar como lista');
        await write('Nombre', 'Rock');
        await press('Guardar');

        expect(api.mine.create).toHaveBeenCalledWith(
            expect.objectContaining({ name: 'Rock', filter: expect.objectContaining({ genres: ['Rock'] }) }),
        );
    });
});
