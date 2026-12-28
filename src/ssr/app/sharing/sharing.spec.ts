import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { PartError, RtcConnection } from '@litline/vitral/transfer';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { TrackDownload } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../device/device.store';
import { Bytes, ILocalSong } from '../device/interfaces/device.interface';

import { SongServer } from './classes/song-server.class';
import { HASHES, SongTaker } from './classes/song-taker.class';
import { hashesOf, hashOf, hexOf, printOf as printOfSong } from './functions/hashes-of.function';
import { SharingStore } from './sharing.store';

const SIZE = 150_000;
const PART = 64 * 1024;
const all = Uint8Array.from({ length: SIZE }, (_, index) => index % 251);
const parts = [0, 1, 2].map((part) => all.slice(part * PART, (part + 1) * PART));
const local: ILocalSong = { size: SIZE, type: 'audio/flac', partSize: PART, part: async (part) => parts[part] };
const printOf = (some: Bytes[]) => printOfSong(SIZE, PART, some);

/** One side of a channel, and a connection that opens at once */
class FakeChannel extends EventTarget {
    public binaryType = '';
    public bufferedAmount = 0;
    public bufferedAmountLowThreshold = 0;
    public readonly sent: (string | Bytes)[] = [];
    public send(data: string | Bytes) {
        this.sent.push(data);
    }
    public ask(data: unknown) {
        this.dispatchEvent(new MessageEvent('message', { data }));
    }
    public get answers() {
        return this.sent.filter((one) => typeof one === 'string').map((one) => JSON.parse(one));
    }
}

class FakePeer extends EventTarget {
    public static last: FakePeer;
    public iceGatheringState = 'complete';
    public connectionState = 'connected';
    public localDescription = { sdp: 'answer' };
    public readonly channel = new FakeChannel();
    public closed = false;
    constructor() {
        super();
        FakePeer.last = this;
    }
    public async setRemoteDescription({ sdp }: { sdp: string }) {
        if (sdp === 'broken') {
            throw new Error('It is not one');
        }
    }
    public async setLocalDescription() {}
    public close() {
        this.closed = true;
    }
    public open() {
        this.dispatchEvent(Object.assign(new Event('datachannel'), { channel: this.channel }));

        return this.channel;
    }
}

const until = (check: () => void) => vi.waitFor(check, { interval: 1 });

describe('SongServer', () => {
    const offer = { id: 'one', song: 'song', sdp: 'offer', near: false };
    let server: SongServer;

    beforeEach(() => {
        vi.stubGlobal('RTCPeerConnection', FakePeer);
        server = new SongServer({
            find: async (song) => (song === 'song' ? local : undefined),
            stunUrls: async () => ['stun:one'],
        });
    });
    afterEach(() => {
        server.close();
        vi.unstubAllGlobals();
    });

    it('should give the parts of the song, and what they have to be', async () => {
        await expect(server.accept(offer)).resolves.toBe('answer');
        const channel = FakePeer.last.open();

        channel.ask(JSON.stringify({ type: 'get', id: 1, part: 1 }));
        await until(() => expect(channel.answers).toHaveLength(1));
        expect(channel.sent[0]).toStrictEqual(parts[1]);
        expect(channel.answers[0]).toStrictEqual({ type: 'sent', id: 1, sha256: hexOf(await hashOf(parts[1])) });

        channel.ask(JSON.stringify({ type: 'get', id: 2, part: HASHES }));
        await until(() => expect(channel.answers).toHaveLength(2));
        expect(hexOf(await hashOf(channel.sent[2] as Bytes))).toBe(await printOf(parts));

        channel.ask(JSON.stringify({ type: 'get', id: 3, part: 3 }));
        await until(() => expect(channel.answers[2]).toStrictEqual({ type: 'error', id: 3, code: 'BAD_REQUEST' }));
    });

    it('should not take more than it can, nor what it does not have', async () => {
        await expect(server.accept({ ...offer, song: 'other' })).resolves.toBeUndefined();
        await expect(server.accept({ ...offer, sdp: 'broken' })).resolves.toBeUndefined();
        expect(FakePeer.last.closed).toBe(true);

        for (let time = 0; time < 3; time++) {
            await expect(server.accept(offer)).resolves.toBe('answer');
        }

        await expect(server.accept(offer)).resolves.toBeUndefined();
        FakePeer.last.connectionState = 'failed';
        FakePeer.last.dispatchEvent(new Event('connectionstatechange'));
        await expect(server.accept(offer)).resolves.toBe('answer');
    });

    it('should leave whoever does not speak as it should', async () => {
        await server.accept(offer);
        const { last } = FakePeer;
        last.open().ask('what?');

        await until(() => expect(last.closed).toBe(true));
    });
});

describe('SongTaker', () => {
    const pass = async () => ({ size: SIZE, partSize: PART, print: await printOf(parts) }) as TrackDownload;
    const connection = (given = parts, list = given) => ({
        close: vi.fn(),
        put: vi.fn(),
        roundTrip: vi.fn(),
        get: vi.fn(async ({ part }: { part: number }) =>
            part === HASHES ? hashesOf(list.length, (one) => list[one]) : given[part],
        ),
    });

    it('should take a song that is what Surco says', async () => {
        const from = connection();
        const giver = await SongTaker.open(from, 'song', await pass());

        await expect(giver.get(2)).resolves.toStrictEqual(parts[2]);
        giver.close();
        expect(from.close).toHaveBeenCalledOnce();
    });

    it('should not take anything else', async () => {
        const bad = [parts[0], parts[0], parts[2]];
        const liar = connection(bad);
        await expect(SongTaker.open(liar, 'song', await pass())).rejects.toBeInstanceOf(PartError);
        expect(liar.close).toHaveBeenCalledOnce();

        const giver = await SongTaker.open(connection(bad, parts), 'song', await pass());
        await expect(giver.get(0)).resolves.toBeDefined();
        await expect(giver.get(1)).rejects.toBeInstanceOf(PartError);
    });

    it('should leave a device that is slower than the music', async () => {
        const giver = await SongTaker.open(connection(), 'song', await pass());
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 10_000);

        await giver.get(0);
        await expect(giver.get(1)).rejects.toThrow('too slow');
        vi.restoreAllMocks();
    });
});

describe('SharingStore', () => {
    class FakeEvents extends EventTarget {
        public static readonly CLOSED = 2;
        public static all: FakeEvents[] = [];
        public readyState = 1;
        public readonly close = vi.fn();
        constructor(public readonly url: string) {
            super();
            FakeEvents.all.push(this);
        }
    }

    let api: ReturnType<typeof getApi>;
    const kept = signal(new Map([['song', { id: 'song', usedAt: 1 }]]));

    const start = async (navigator: object = {}) => {
        vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (X11; Linux)', ...navigator });
        TestBed.configureTestingModule({
            providers: [
                provideAppTesting(api),
                { provide: DeviceStore, useValue: { kept, ready: signal(true), enter: vi.fn(), peek: async () => local } },
            ],
        });
        await TestBed.inject(SessionStore).load();
        const store = TestBed.inject(SharingStore);
        vi.spyOn(TestBed.inject(SharingStore)['feedback'], 'done').mockImplementation(() => {});
        store.start();
        store.start();
        TestBed.tick();

        return store;
    };

    beforeEach(() => {
        localStorage.clear();
        FakeEvents.all = [];
        vi.stubGlobal('RTCPeerConnection', FakePeer);
        vi.stubGlobal('EventSource', FakeEvents);
        api = getApi();
        api.me.mockResolvedValue(ADA_ME);
        api.connections.settings.mockResolvedValue({ stunUrls: [] });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        vi.unstubAllGlobals();
    });

    it('should say what it has, and answer who wants it', async () => {
        const store = await start();
        const reach = vi.spyOn(store['phone'], 'reach');
        const [events] = FakeEvents.all;

        expect(FakeEvents.all).toHaveLength(1);
        expect(store['feedback'].done).toHaveBeenCalledOnce();
        events.dispatchEvent(new Event('open'));
        await until(() => expect(api.sharing.setSongs).toHaveBeenCalledWith(expect.any(String), ['song']));
        const data = JSON.stringify({ id: 'offer', song: 'song', sdp: 'sdp', near: true });
        events.dispatchEvent(new MessageEvent('offer', { data }));
        await until(() => expect(api.sharing.answer).toHaveBeenCalledWith('offer', 'answer'));
        expect(reach).toHaveBeenCalledExactlyOnceWith('sdp');

        // Neither gives nor takes
        store.set(false);
        TestBed.tick();
        expect(events.close).toHaveBeenCalledOnce();
        expect(store.canBorrow({ devices: 1, print: 'print' } as TrackDownload)).toBe(false);
        store.set(true);
        expect(store.canBorrow({ devices: 1, print: 'print' } as TrackDownload)).toBe(true);
        expect(store.canBorrow({ devices: 1 } as TrackDownload)).toBe(false);
    });

    it.each([
        ['with mobile data', { connection: { type: 'cellular' } }, 0],
        ['when it saves data', { connection: { saveData: true } }, 0],
        ['in a phone that does not say its network', { userAgent: 'Android Mobile' }, 0],
        ['in a phone with wifi', { userAgent: 'Android Mobile', connection: { type: 'wifi' } }, 1],
    ])('should think of who pays %s', async (_name, navigator, opened) => {
        await start(navigator);
        expect(FakeEvents.all).toHaveLength(opened);
    });

    it('should remember that somebody turned it off', async () => {
        localStorage.setItem('surco-sharing', 'off');
        const store = await start();

        expect(store.enabled()).toBe(false);
        expect(FakeEvents.all).toHaveLength(0);
        expect(store['feedback'].done).not.toHaveBeenCalled();
    });

    it('should take a song from another device, and count it', async () => {
        const store = await start();
        const reach = vi.spyOn(store['phone'], 'reach');
        const pass = { size: SIZE, partSize: PART, print: await printOf(parts), devices: 1 } as TrackDownload;
        const close = vi.fn();
        const get = async ({ part }: { part: number }) =>
            part === HASHES ? hashesOf(3, (one) => parts[one]) : parts[part];
        const open = vi.spyOn(RtcConnection, 'open');
        open.mockImplementation(async (_urls, connect) => {
            await connect('offer');

            return { get, close } as never;
        });
        api.sharing.connect.mockResolvedValueOnce({ sdp: 'answer', near: true });

        await expect(store.borrow('song', pass)).resolves.toBeDefined();
        expect(api.sharing.connect).toHaveBeenCalledWith('song', 'offer');
        // Android asks before letting reach it
        expect(reach).toHaveBeenCalledExactlyOnceWith('answer');
        open.mockRejectedValue(new Error('nobody'));
        await expect(store.borrow('song', pass)).resolves.toBeUndefined();

        store.count('shared', 10);
        api.sharing.report.mockRejectedValueOnce(new Error('down'));
        window.dispatchEvent(new Event('pagehide'));
        await new Promise((resolve) => setTimeout(resolve));
        store.count('direct', 5);
        window.dispatchEvent(new Event('pagehide'));
        expect(api.sharing.report).toHaveBeenLastCalledWith({ direct: 5, relayed: 0, shared: 10, tries: 2, reached: 1 });
    });

    it('should tell what a song is after bringing all of it', async () => {
        const store = await start();
        const pass = { size: SIZE, partSize: PART, devices: 0 } as TrackDownload;
        await store.vouch('song', pass, parts);
        expect(api.sharing.savePrint).toHaveBeenCalledExactlyOnceWith('song', await printOf(parts));

        await store.vouch('song', { ...pass, print: await printOf(parts) }, parts);
        expect(api.sharing.savePrint).toHaveBeenCalledOnce();
    });
});
