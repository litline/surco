import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { ADA_ME, getApi, getSong } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getDeviceParts } from '@mocks/device.mock';

import { Album, AlbumDetail, Home, List, ListDetail, SearchResults, ViewDetail } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { DEVICE_PARTS, DeviceStore } from '../device/device.store';
import { MineStore } from '../mine/mine.store';
import { PlayerStore } from '../player/player.store';

import { ICarItem } from './car.interface';
import { CarStore } from './car.store';

const [ONE, TWO] = [getSong('one', { title: 'Abre la puerta' }), getSong('two', { title: 'Luminosa mañana' })];
const PATIO: Album = {
    ...{ id: 'patio', title: 'El patio', artist: { id: 'triana', name: 'Triana' }, type: 'album', tracks: 2 },
    ...{ coverId: 'cover', publishedAt: '' },
};
const RECORD = { ...PATIO, songs: [ONE, TWO] } as unknown as AlbumDetail;
const LIST: List = { id: 'car', name: 'Para el coche', tracks: 1, coverId: 'cover', updatedAt: '' };
const FOUND: SearchResults = { artists: [], albums: [], songs: [] };
const status = (code: number) => Object.assign(new Error('no'), { status: code });

describe('CarStore', () => {
    const api = getApi();
    const said: Record<string, unknown>[] = [];
    const playing = {
        ...{ song: vi.fn(), playing: vi.fn(), toggle: vi.fn(), play: vi.fn(), playShuffled: vi.fn() },
        ...{ shuffle: vi.fn(), repeat: vi.fn(), toggleShuffle: vi.fn(), toggleRepeat: vi.fn(), next: vi.fn(), previous: vi.fn() },
    };
    let hear: (event: { data: string }) => void;
    let session: SessionStore;
    let last = 0;

    /** As the car does */
    const ask = async (question: object) => {
        const id = ++last;

        hear({ data: JSON.stringify({ ...question, id }) });

        return vi.waitFor(() => {
            const answer = said.find((one) => one['id'] === id);
            expect(answer).toBeDefined();

            return answer as { items: ICarItem[]; image?: string; done?: boolean; error?: string; text?: string };
        });
    };
    const browse = async (place: string) => (await ask({ type: 'browse', place })).items;
    const begin = async () => {
        await session.refresh();
        await TestBed.inject(MineStore).load();
        TestBed.inject(CarStore).start();
    };
    /** The network goes, after having been here */
    const lose = async () => {
        api.me.mockRejectedValue(new Error('offline'));
        await session.refresh();
    };

    beforeEach(() => {
        said.length = 0;
        vi.stubGlobal('surcoCar', {
            postMessage: (text: string) => said.push(JSON.parse(text)),
            addEventListener: (_: string, listener: typeof hear) => (hear = listener),
        });
        api.me.mockResolvedValue(ADA_ME);
        api.albums.get.mockResolvedValue(RECORD);
        api.mine.get.mockResolvedValue({ favorites: [], lists: [LIST] });
        playing.song.mockReturnValue(undefined);
        playing.playing.mockReturnValue(false);
        playing.shuffle.mockReturnValue(false);
        playing.repeat.mockReturnValue('off');
        TestBed.configureTestingModule({
            providers: [
                provideAppTesting(api),
                { provide: DEVICE_PARTS, useValue: getDeviceParts().parts },
                { provide: PlayerStore, useValue: playing },
            ],
        });
        session = TestBed.inject(SessionStore);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('should show the first screen, and play a record from one of its songs', async () => {
        api.home.mockResolvedValue({
            views: [{ id: 'calm', name: 'Calma', text: 'Para el atasco', tracks: 3 }],
            habits: [{ id: 'repeat', tracks: 6, coverId: 'cover' }],
            recent: [PATIO],
            latest: [PATIO],
        } satisfies Home);
        await begin();
        TestBed.inject(CarStore).start();
        expect(said).toStrictEqual([{ type: 'ready' }]);

        const record = { id: 'album:patio', title: 'El patio', text: 'Triana', cover: 'cover', opens: true };
        expect(await browse('home')).toStrictEqual([
            { id: 'view:calm', title: 'Calma', text: 'Para el atasco', opens: true, group: 'Destacado' },
            {
                ...{ id: 'list:repeat', title: 'Lo que más pones', text: 'Tus canciones de los últimos 30 días' },
                ...{ cover: 'cover', opens: true, group: 'Para ti' },
            },
            { ...record, group: 'Lo último que has escuchado' },
            { ...record, group: 'Recién publicado' },
        ]);

        const song = { text: 'Triana', cover: 'cover' };
        expect(await browse('album:patio')).toStrictEqual([
            { id: 'album:patio/*', title: 'Orden aleatorio' },
            { id: 'album:patio/one', title: 'Abre la puerta', ...song },
            { id: 'album:patio/two', title: 'Luminosa mañana', ...song },
        ]);

        const songs = [ONE, TWO].map(({ id }) => expect.objectContaining({ id }));
        expect((await ask({ type: 'play', item: 'album:patio/two' })).done).toBe(true);
        expect(playing.play).toHaveBeenLastCalledWith(songs, 1, false, 'album');
        await ask({ type: 'play', item: 'album:patio/retired' });
        expect(playing.play).toHaveBeenLastCalledWith(songs, 0, false, 'album');
        await ask({ type: 'play', item: 'album:patio/*' });
        expect(playing.playShuffled).toHaveBeenLastCalledWith(songs, 'album');
    });

    it('should open lists, favourites, views and artists', async () => {
        api.mine.list.mockResolvedValue({ ...LIST, songs: [ONE], more: false } as ListDetail);
        api.mine.favorites.mockResolvedValue({ songs: [TWO], more: false });
        api.songs.view.mockResolvedValue({ id: 'calm', name: 'Calma', tracks: 1, songs: [ONE] } as unknown as ViewDetail);
        api.songs.list.mockResolvedValue({ songs: [TWO], more: false });
        await begin();

        expect(await browse('lists')).toStrictEqual([
            { id: 'list:car', title: 'Para el coche', text: '1 canción', cover: 'cover', opens: true },
        ]);
        const titles = async (place: string) => (await browse(place)).map(({ id }) => id);
        expect(await titles('list:car')).toStrictEqual(['list:car/one']);
        expect(await titles('list:favorites')).toStrictEqual(['list:favorites/two']);
        api.mine.habit.mockResolvedValue({ songs: [ONE], more: false });
        expect(await titles('list:repeat')).toStrictEqual(['list:repeat/one']);
        expect(api.mine.habit).toHaveBeenCalledWith('repeat');
        expect(await titles('view:calm')).toStrictEqual(['view:calm/one']);
        expect(await titles('artist:triana')).toStrictEqual(['artist:triana/two']);
        expect((await ask({ type: 'browse', place: 'nowhere' })).error).toBe('nothing');
    });

    it('should have what is downloaded without network, and only that', async () => {
        api.songs.available.mockResolvedValue([ONE, TWO]);
        await begin();
        const device = TestBed.inject(DeviceStore);
        await device.known();
        await device.ask({ kind: 'album', detail: RECORD });
        await device.ask({ kind: 'song', detail: ONE });
        await device.keep('one', { size: 3, type: '', partSize: 3 }, [new Uint8Array(3)]);
        await lose();

        const kept = await browse('home');
        expect(kept).toStrictEqual(await browse('downloads'));
        expect(kept.map(({ id, group }) => [id, group])).toStrictEqual([
            ['album:patio', undefined],
            ['downloads/one', 'Canciones'],
        ]);
        expect(await browse('lists')).toStrictEqual([]);
        expect(await browse('album:patio')).toHaveLength(3);
        await ask({ type: 'play', item: 'downloads/one' });
        expect(playing.play).toHaveBeenLastCalledWith([ONE], 0, false, 'other');

        expect((await ask({ type: 'find', text: 'puerta triana' })).items.map(({ id }) => id)).toStrictEqual([
            'find:puerta triana/one',
        ]);
        await ask({ type: 'say', text: '' });
        expect(playing.playShuffled).toHaveBeenLastCalledWith([expect.objectContaining({ id: 'one' })], 'other');
        api.artists.get.mockRejectedValue(new Error('offline'));
        api.songs.list.mockRejectedValue(new Error('offline'));
        expect(await ask({ type: 'browse', place: 'artist:triana' })).toMatchObject({
            error: 'offline',
            text: 'Sin conexión. Prueba con lo descargado.',
        });
    });

    it('should look for something, and play what is said', async () => {
        api.search.mockResolvedValue({
            artists: [{ id: 'triana', name: 'Triana', albums: 1, tracks: 2 }] as unknown as SearchResults['artists'],
            albums: [PATIO],
            songs: [TWO, ONE],
        });
        api.songs.list.mockResolvedValue({ songs: [TWO], more: false });
        api.mine.list.mockResolvedValue({ ...LIST, songs: [ONE], more: false } as ListDetail);
        await begin();

        expect((await ask({ type: 'find', text: 'a' })).items.map(({ id, group }) => [id, group])).toStrictEqual([
            ['artist:triana', 'Artistas'],
            ['album:patio', 'Discos'],
            ['find:a/two', 'Canciones'],
            ['find:a/one', 'Canciones'],
        ]);
        const heard = async (text: string) => {
            await ask({ type: 'say', text });

            return playing.play.mock.lastCall as unknown[];
        };
        // By its name, whatever it is
        expect(await heard('¡el PATIO!')).toStrictEqual([
            ...[[expect.anything(), expect.anything()], 0, false, 'album'],
        ]);
        expect(await heard('luminosa manana')).toStrictEqual([[TWO, ONE], 0, false, 'search']);
        expect(await heard('abre la puerta')).toStrictEqual([[TWO, ONE], 1, false, 'search']);
        expect(await heard('para el coche')).toStrictEqual([[ONE], 0, false, 'list']);
        // With only a part of it, the biggest thing
        expect(await heard('trian')).toStrictEqual([[TWO], 0, false, 'artist']);
        api.search.mockResolvedValue({ ...FOUND, songs: [ONE] });
        expect(await heard('puerta')).toStrictEqual([[ONE], 0, false, 'search']);
        api.search.mockResolvedValue(FOUND);
        expect((await ask({ type: 'say', text: 'xyz' })).error).toBe('nothing');
    });

    it('should play anything when nobody says what', async () => {
        api.home.mockResolvedValue({ views: [], habits: [], recent: [], latest: [PATIO] });
        await begin();
        await ask({ type: 'say', text: ' ' });
        expect(playing.play).toHaveBeenLastCalledWith(
            ...[[expect.anything(), expect.anything()], 0, false, 'album'],
        );

        api.mine.get.mockResolvedValue({ favorites: ['two'], lists: [] });
        api.mine.favorites.mockResolvedValue({ songs: [TWO], more: false });
        await TestBed.inject(MineStore).load();
        await ask({ type: 'say', text: '' });
        expect(playing.playShuffled).toHaveBeenLastCalledWith([TWO], 'list');

        playing.song.mockReturnValue(ONE);
        await ask({ type: 'say', text: '' });
        expect(playing.toggle).toHaveBeenCalledTimes(1);
        playing.playing.mockReturnValue(true);
        await ask({ type: 'say', text: '' });
        expect(playing.toggle).toHaveBeenCalledTimes(1);
    });

    it('should have what is one press away in the widgets, and play it', async () => {
        const other = { ...PATIO, id: 'other', title: 'Otro' };
        api.home.mockResolvedValue({ views: [], habits: [], recent: [PATIO], latest: [other, PATIO] });
        await begin();
        const record = { text: 'Triana', cover: 'cover' };
        const records = [
            { id: 'album:patio/', title: 'El patio', ...record },
            { id: 'album:other/', title: 'Otro', ...record },
        ];
        const shelf = async () => (await ask({ type: 'shelf' })).items;
        expect(await shelf()).toStrictEqual(records);

        api.mine.get.mockResolvedValue({ favorites: ['two'], lists: [] });
        expect(await shelf()).toStrictEqual([
            { id: 'list:favorites/', title: 'Favoritos', text: '1 canción' },
            ...records,
        ]);
        await ask({ type: 'play', item: 'album:patio/' });
        expect(playing.play).toHaveBeenLastCalledWith(
            ...[[expect.anything(), expect.anything()], 0, false, 'album'],
        );

        await lose();
        expect(await shelf()).toStrictEqual([]);
        const device = TestBed.inject(DeviceStore);
        await device.ask({ kind: 'album', detail: RECORD });
        await device.ask({ kind: 'song', detail: ONE });
        expect((await shelf()).map(({ id }) => id)).toStrictEqual(['album:patio/', 'downloads/one']);
    });

    it('should say how it plays, and change it from a widget', async () => {
        api.mine.get.mockResolvedValue({ favorites: ['one'], lists: [] });
        expect((await begin(), await ask({ type: 'change', what: 'shuffle' })).error).toBe('nothing');
        expect(said.filter(({ type }) => type === 'modes')).toStrictEqual([]);

        playing.song.mockReturnValue(ONE);
        await ask({ type: 'change', what: 'shuffle' });
        expect(playing.toggleShuffle).toHaveBeenCalledTimes(1);
        await ask({ type: 'change', what: 'repeat' });
        expect(playing.toggleRepeat).toHaveBeenCalledTimes(1);
        await ask({ type: 'change', what: 'favorite' });
        expect(api.mine.setFavorite).toHaveBeenLastCalledWith('one', false);

        await ask({ type: 'say', text: '', then: 'next' });
        expect(playing.next).toHaveBeenCalledTimes(1);
        expect(playing.toggle).toHaveBeenCalledTimes(1);
        playing.playing.mockReturnValue(true);
        await ask({ type: 'say', text: '', then: 'previous' });
        expect(playing.previous).toHaveBeenCalledTimes(1);
        expect(playing.toggle).toHaveBeenCalledTimes(1);
    });

    it('should tell the widgets the modes of the song, and open its screen', async () => {
        const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
        const modes = () => said.filter(({ type }) => type === 'modes').map((one) => one['modes']);
        playing.song.mockReturnValue(ONE);
        api.mine.setFavorite.mockResolvedValue(undefined);
        await begin();
        TestBed.tick();
        expect(modes()).toStrictEqual([{ favorite: false, shuffle: false, repeat: 'off' }]);
        await TestBed.inject(MineStore).toggleFavorite(ONE);
        TestBed.tick();
        expect(modes().at(-1)).toStrictEqual({ favorite: true, shuffle: false, repeat: 'off' });
        await ask({ type: 'now' });
        expect(go).toHaveBeenCalledWith('/now');
    });

    it('should bring the covers', async () => {
        const bring = vi.spyOn(window, 'fetch').mockResolvedValue(new Response(new Uint8Array([1, 2, 255])));
        await begin();
        expect((await ask({ type: 'cover', cover: 'cover' })).image).toBe('AQL/');
        expect(bring).toHaveBeenCalledWith('/api/covers/cover/large');
        bring.mockResolvedValue(new Response(null, { status: 404 }));
        expect((await ask({ type: 'cover', cover: 'other' })).error).toBe('nothing');
    });

    it('should say why there is nothing', async () => {
        api.me.mockRejectedValue(status(401));
        await begin();
        expect(await ask({ type: 'browse', place: 'home' })).toMatchObject({
            error: 'login',
            text: 'Abre Surco en el móvil para entrar.',
        });

        api.me.mockResolvedValue({ ...ADA_ME, permissions: [] });
        await session.refresh();
        expect((await ask({ type: 'say', text: '' })).error).toBe('forbidden');
        api.me.mockResolvedValue(ADA_ME);
        await session.refresh();
        api.home.mockRejectedValue(status(500));
        expect((await ask({ type: 'browse', place: 'home' })).error).toBe('error');
        api.home.mockRejectedValue(status(401));
        expect((await ask({ type: 'browse', place: 'home' })).error).toBe('login');
    });

    it('should do nothing outside of the app of Android', async () => {
        vi.stubGlobal('surcoCar', undefined);
        await begin();
        expect(said).toStrictEqual([]);
    });
});
