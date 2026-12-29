import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi, getSong } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getDeviceParts } from '@mocks/device.mock';
import { getScreen } from '@mocks/screen.mock';

import { AlbumDetail } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { LoaderService } from '../player/loader.service';

import { DownloadButton } from './components/download-button/download-button';
import { DEVICE_PARTS, DeviceStore } from './device.store';
import { DownloadsPage } from './downloads/downloads';
import { DownloadsStore } from './downloads.store';

const [ONE, TWO, THREE] = ['one', 'two', 'three'].map((id) => getSong(id));
const RECORD = {
    ...{ id: 'patio', title: 'El patio', artist: { id: 'triana', name: 'Triana' }, type: 'album', tracks: 3 },
    ...{ coverId: 'cover', songs: [ONE, TWO, THREE] },
} as unknown as AlbumDetail;

describe('what is downloaded', () => {
    const api = getApi();
    const refused = signal<{ id: string; error: unknown } | undefined>(undefined);
    const loader = { bring: vi.fn(), refused, reach: () => 0, want: vi.fn(), state: signal('idle') };
    let device: DeviceStore;
    let downloads: DownloadsStore;
    let session: SessionStore;

    const settle = async () => {
        await new Promise((resolve) => setTimeout(resolve, 5));
        TestBed.tick();
        await new Promise((resolve) => setTimeout(resolve, 5));
    };
    const arrives = async (id: string) => {
        await device.keep(id, { size: 5_000_000, type: '', partSize: 5_000_000 }, [new Uint8Array(5_000_000)]);
        await settle();
    };

    beforeEach(async () => {
        refused.set(undefined);
        api.me.mockResolvedValue(ADA_ME);
        api.songs.available.mockImplementation(async (ids) => [ONE, TWO, THREE].filter(({ id }) => ids.includes(id)));
        api.albums.get.mockResolvedValue(RECORD);
        TestBed.configureTestingModule({
            providers: [
                provideAppTesting(api, [{ path: '**', children: [] }]),
                { provide: DEVICE_PARTS, useValue: getDeviceParts().parts },
                { provide: LoaderService, useValue: loader },
            ],
        });
        session = TestBed.inject(SessionStore);
        device = TestBed.inject(DeviceStore);
        downloads = TestBed.inject(DownloadsStore);
        await session.refresh();
        // Its key takes a while to be made, and what is asked for before is not kept
        await vi.waitFor(() => expect(device.ready()).toBe(true));
        downloads.start();
        await settle();
    });
    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    it('should bring them in order, a couple at once', async () => {
        await downloads.toggle({ kind: 'album', detail: RECORD });
        await settle();
        expect(loader.bring).toHaveBeenLastCalledWith(['one', 'two']);
        expect(downloads.progress('album:patio')).toStrictEqual({ done: 0, total: 3 });

        await arrives('one');
        expect(loader.bring).toHaveBeenLastCalledWith(['two', 'three']);
        // One of them is not published anymore
        api.songs.available.mockResolvedValue([ONE, THREE]);
        refused.set({ id: 'two', error: { status: 404 } });
        await settle();
        await settle();
        expect(loader.bring).toHaveBeenLastCalledWith(['three']);
        await arrives('three');
        expect(downloads.pending()).toStrictEqual([]);
        expect(downloads.progress('album:patio')).toStrictEqual({ done: 2, total: 2 });
        expect(downloads.progress('album:other')).toBeUndefined();
    });

    it('should wait without network, and compare what there is when it comes back', async () => {
        await downloads.toggle({ kind: 'album', detail: RECORD });
        await arrives('one');
        api.me.mockRejectedValue(new TypeError('fetch failed'));
        await session.refresh();
        await settle();
        expect(session.offline()).toBe(true);
        expect(loader.bring).toHaveBeenLastCalledWith([]);

        api.me.mockResolvedValue(ADA_ME);
        api.songs.available.mockClear();
        api.songs.available.mockResolvedValue([]);
        await session.refresh();
        await settle();
        expect(api.songs.available).toHaveBeenCalledWith(['one', 'two', 'three']);
        expect(device.collections()).toStrictEqual([]);
        expect(device.kept().size).toBe(0);
    });

    it('should have the songs that a record has now', async () => {
        await downloads.toggle({ kind: 'album', detail: { ...RECORD, songs: [ONE] } });
        await downloads.toggle({ kind: 'view', detail: { id: 'pop', name: 'Pop', tracks: 1, songs: [ONE], more: false } });
        await arrives('one');
        await downloads.check();
        expect(api.albums.get).not.toHaveBeenCalled();

        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 7 * 60 * 60_000 });
        api.songs.view.mockRejectedValue({ status: 404 });
        await downloads.check();
        expect(downloads.progress('album:patio')).toStrictEqual({ done: 1, total: 3 });
        expect(downloads.progress('view:pop')).toBeUndefined();
        expect(device.has('one')).toBe(true);
    });

    it('should erase everything when this person can not listen anymore', async () => {
        await downloads.toggle({ kind: 'album', detail: RECORD });
        await arrives('one');
        api.me.mockResolvedValue({ ...ADA_ME, permissions: [] });
        refused.set({ id: 'two', error: { status: 403 } });
        await settle();
        await settle();

        expect(session.state()).toBe('forbidden');
        expect(device.kept().size).toBe(0);
        expect(device.ready()).toBe(false);
    });

    it('should show how much has arrived, and let stop having it', async () => {
        const fixture = TestBed.createComponent(DownloadButton);
        fixture.componentRef.setInput('what', { kind: 'album', detail: RECORD });
        const screen = getScreen(fixture);
        await screen.settle();
        await screen.press('Descargar');
        await screen.settle();
        expect(screen.button('0 de 3 canciones').ariaPressed).toBe('true');

        await Promise.all(['one', 'two', 'three'].map(arrives));
        await screen.settle();
        await screen.press('Descargado');
        await screen.press('Quitar');
        await screen.settle();
        expect(device.collections()).toStrictEqual([]);
        expect(screen.button('Descargar')).toBeDefined();
    });

    it('should have a screen with what there is and how much it takes', async () => {
        const screen = getScreen(TestBed.createComponent(DownloadsPage));
        await screen.settle();
        expect(screen.text()).toContain('Descarga discos');

        await downloads.toggle({ kind: 'album', detail: { ...RECORD, songs: [ONE] } });
        await downloads.toggle({ kind: 'song', detail: TWO });
        device.meet([THREE]);
        await Promise.all(['one', 'two', 'three'].map(arrives));
        await screen.settle();
        expect(screen.all('.row').map((row) => row.textContent!.replace(/\s+/g, ' '))).toStrictEqual([
            expect.stringContaining('Triana · 1 canción'),
        ]);
        expect(screen.all('.songs').map((list) => list.querySelectorAll('li').length)).toStrictEqual([1, 1]);
        expect(screen.text()).toContain('Lo descargado ocupa 10 MB. Lo escuchado, 5 MB.');

        await screen.press('Vaciar lo escuchado');
        expect(device.has('three')).toBe(false);
        await screen.press('Borrar todo');
        await screen.press('Borrar todo');
        await screen.settle();
        expect(device.kept().size).toBe(0);
        expect(screen.text()).toContain('Descarga discos');
    });
});
