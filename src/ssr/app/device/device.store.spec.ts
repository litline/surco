import { TestBed } from '@angular/core/testing';

import { ADA_ME, getSong } from '@mocks/api.mock';
import { getDeviceParts } from '@mocks/device.mock';

import { AlbumDetail } from '@package';

import { DEVICE_PARTS, DeviceStore } from './device.store';
import { Bytes, IOwner } from './interfaces/device.interface';

const PART = 10;
const DAY = 24 * 60 * 60_000;
const [ONE, TWO, THREE] = ['one', 'two', 'three'].map((id) => getSong(id));
const RECORD = {
    ...{ id: 'patio', title: 'El patio', artist: { id: 'triana', name: 'Triana' }, type: 'album', tracks: 2 },
    ...{ coverId: 'cover', songs: [ONE, TWO] },
} as unknown as AlbumDetail;
const BOB = { ...ADA_ME, id: 'bob', name: 'Bob' };

describe('DeviceStore', () => {
    let device: ReturnType<typeof getDeviceParts>;
    let store: DeviceStore;

    const bytesOf = (id: string, size: number) => Uint8Array.from({ length: size }, (_, i) => id.charCodeAt(0) + i);
    const partsOf = (id: string, size: number): Bytes[] =>
        Array.from({ length: Math.ceil(size / PART) }, (_, part) =>
            bytesOf(id, size).slice(part * PART, (part + 1) * PART),
        );
    const keep = (id: string, size = 25) =>
        store.keep(id, { size, type: 'audio/flac', partSize: PART }, partsOf(id, size));
    /** The page is opened again */
    const open = () => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({ providers: [{ provide: DEVICE_PARTS, useValue: device.parts }] });
        store = TestBed.inject(DeviceStore);
    };
    const owner = () => device.shelves.get('device owner') as IOwner;

    beforeEach(async () => {
        device = getDeviceParts();
        open();
        await store.enter(ADA_ME);
    });
    afterEach(() => vi.useRealTimers());

    it('should keep what was asked for encrypted, and read any part of it', async () => {
        await store.ask({ kind: 'album', detail: RECORD });
        await keep('one');

        expect(store.isDownloaded('one')).toBe(true);
        expect(store.isDownloaded('two')).toBe(false);
        expect(store.used()).toStrictEqual({ downloaded: 25, cached: 0 });
        const written = new Uint8Array(await device.written.get('one')!.arrayBuffer());
        expect(written).toHaveLength(25 + 3 * 28);
        expect(String(written)).not.toContain(String(bytesOf('one', 5)));
        expect(owner().key.extractable).toBe(false);

        const song = (await store.open('one'))!;
        expect(song).toMatchObject({ size: 25, type: 'audio/flac', partSize: PART });
        expect([...(await song.part(2))]).toStrictEqual([...bytesOf('one', 25)].slice(20));
        await expect(store.open('two')).resolves.toBeUndefined();
        expect(device.parts.covers.keepOnly).toHaveBeenLastCalledWith(['cover']);
    });

    it('should not accept a part in the place of another one', async () => {
        await store.ask({ kind: 'album', detail: RECORD });
        await Promise.all([keep('one'), keep('two')]);
        device.written.set('one', device.written.get('two')!);

        await expect((await store.open('one'))!.part(0)).rejects.toThrow();
        // Nor something that is not whole
        device.written.set('one', new Blob(['short']));
        await expect(store.open('one')).resolves.toBeUndefined();
        expect(store.has('one')).toBe(false);
    });

    it('should keep what is listened to while there is room, and forget the oldest', async () => {
        await store.setLimit(50);
        store.meet([ONE, TWO, THREE]);
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() });

        for (const id of ['one', 'two']) {
            await keep(id);
            vi.advanceTimersByTime(1000);
        }

        await store.open('one');
        vi.advanceTimersByTime(1000);
        await keep('three');
        expect(store.cached().map(({ id }) => id)).toStrictEqual(['three', 'one']);
        expect([...device.written.keys()].sort()).toStrictEqual(['one', 'three']);
        expect(store.isDownloaded('one')).toBe(false);

        // What somebody asks for does not count, and it does not come again
        await store.ask({ kind: 'song', detail: ONE });
        expect(store.isDownloaded('one')).toBe(true);
        await store.setLimit(0);
        expect([...store.kept().keys()]).toStrictEqual(['one']);
        await keep('two');
        expect(store.has('two')).toBe(false);
    });

    it('should be there when the page is opened again, also without network', async () => {
        await store.ask({ kind: 'album', detail: RECORD });
        await keep('one');
        open();

        expect(store.has('one')).toBe(false);
        await expect(store.last()).resolves.toStrictEqual({
            ...{ id: 'ada', name: 'Ada', email: 'ada@example.com' },
            permissions: ['use'],
        });
        expect(store.isDownloaded('one')).toBe(true);
        expect(store.find('album:patio')!.detail).toStrictEqual(RECORD);
    });

    it('should not open after too long without connecting, until Surco says so', async () => {
        await store.ask({ kind: 'album', detail: RECORD });
        await keep('one');
        vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31 * DAY });
        open();

        await expect(store.last()).resolves.toBeUndefined();
        await expect(store.open('one')).resolves.toBeUndefined();
        await store.enter(ADA_ME);
        await expect(store.open('one')).resolves.toBeDefined();

        // The session has also ended, and nobody has come back
        vi.setSystemTime(Date.now() + 31 * DAY);
        await store.close();
        expect(device.shelves.size).toBe(0);
        expect(device.written.size).toBe(0);
    });

    it('should wait closed for the same person when the session ends', async () => {
        await store.ask({ kind: 'song', detail: ONE });
        await keep('one');
        await store.close();
        expect(store.ready()).toBe(false);
        await expect(store.last()).resolves.toBeUndefined();

        await store.enter(ADA_ME);
        expect(store.isDownloaded('one')).toBe(true);
        await store.close();
        await store.enter(BOB);
        expect(store.kept().size).toBe(0);
        expect(device.written.size).toBe(0);
        expect(owner().person.id).toBe('bob');
    });

    it('should leave nothing when this person leaves', async () => {
        await store.ask({ kind: 'album', detail: RECORD });
        await keep('one');
        localStorage.setItem('surco-queue-ada', '{}');
        // One that was being written
        const late = keep('two');
        await Promise.all([store.wipe(), late]);

        expect(device.shelves.size).toBe(0);
        expect(device.written.size).toBe(0);
        expect(device.parts.covers.clear).toHaveBeenCalled();
        expect({ ...localStorage }).toStrictEqual({});
        expect(store.ready()).toBe(false);
    });

    it('should finish erasing the next time, if it was closed in the middle', async () => {
        await store.ask({ kind: 'song', detail: ONE });
        await keep('one');
        localStorage.setItem('surco-erasing', 'yes');
        open();

        await expect(store.last()).resolves.toBeUndefined();
        expect(device.written.size).toBe(0);
    });

    it('should take away what is not published anymore', async () => {
        await store.ask({ kind: 'album', detail: RECORD });
        await store.ask({ kind: 'view', detail: { id: 'pop', name: 'Pop', tracks: 2, songs: [TWO, THREE], more: false } });
        await store.ask({ kind: 'song', detail: THREE });
        await Promise.all([keep('one'), keep('two'), keep('three')]);

        await store.update(['one', 'two', 'three'], [{ ...ONE, title: 'Another name' }]);
        expect(store.collections().map(({ id, detail }) => [id, (detail as AlbumDetail).tracks])).toStrictEqual([
            ['album:patio', 1],
        ]);
        expect([...store.kept().values()].map(({ song }) => song.title)).toStrictEqual(['Another name']);
        expect([...device.written.keys()]).toStrictEqual(['one']);
    });

    it('should leave the songs that are also in something else', async () => {
        await store.ask({ kind: 'album', detail: RECORD });
        await store.ask({ kind: 'song', detail: ONE });
        await Promise.all([keep('one'), keep('two')]);
        await store.leave('album:patio');
        expect([...store.kept().keys()]).toStrictEqual(['one']);

        await store.leaveAll();
        expect(store.collections()).toStrictEqual([]);
        expect(device.written.size).toBe(0);
        expect(store.ready()).toBe(true);
    });

    it('should say when there is no room, after giving the one of what nobody asked for', async () => {
        store.meet([THREE]);
        await keep('three');
        await store.ask({ kind: 'album', detail: RECORD });
        const write = vi.spyOn(device.parts.files, 'write').mockRejectedValueOnce(new Error('No room'));
        await keep('one');
        expect([...store.kept().keys()]).toStrictEqual(['one']);
        expect(store.full()).toBe(false);

        write.mockRestore();
        // Firefox does not say that it could not
        Object.assign(device.disk, { room: 20, silent: true });
        await keep('two');
        expect(store.full()).toBe(true);
        expect(store.has('two')).toBe(false);
        expect([...device.written.keys()]).toStrictEqual(['one']);

        Object.assign(device.disk, { silent: false });
        await store.leave('album:patio');
        expect(store.full()).toBe(false);
    });

    it('should work without keeping anything where the browser does not let it', async () => {
        device.parts.records.get = () => Promise.reject(new Error('A private window'));
        open();
        await store.enter(ADA_ME);

        expect(store.ready()).toBe(false);
        expect(store.unable()).toBe(true);
        await store.ask({ kind: 'song', detail: ONE });
        await keep('one');
        await expect(store.open('one')).resolves.toBeUndefined();
        expect(device.written.size).toBe(0);
    });
});
