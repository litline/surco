import { TestBed } from '@angular/core/testing';

import { invoke } from '@tauri-apps/api/core';

import { Phone } from './phone.service';

vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn().mockResolvedValue(undefined),
    Channel: class {
        constructor(public readonly onmessage: unknown) {}
    },
}));

describe('Phone', () => {
    const now = { title: 'One', artist: 'Ada', album: 'All', playing: true, position: 1, duration: 60 };
    const calls = (command: string) =>
        vi.mocked(invoke).mock.calls.filter(([name]) => name === command).map(([, values]) => values);
    const open = () => {
        TestBed.configureTestingModule({});
        const phone = TestBed.inject(Phone);
        TestBed.tick();

        return phone;
    };

    beforeEach(() => {
        vi.mocked(invoke).mockClear();
        vi.stubGlobal('isTauri', true);
        vi.stubGlobal('navigator', { userAgent: 'Android' });
        vi.spyOn(window, 'fetch').mockImplementation(async () => new Response(new Uint8Array([1, 2, 255])));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('should tell the lock screen what plays, with the cover only once', async () => {
        const phone = open();

        phone.play(now, '/cover');
        phone.play({ ...now, position: 30 }, '/cover');
        phone.play({ ...now, title: 'Two' });
        phone.play(undefined);
        await vi.waitFor(() => expect(calls('playing')).toHaveLength(4));
        expect(calls('theme')).toStrictEqual([{ dark: expect.any(Boolean) }]);
        expect(calls('playing')).toStrictEqual([
            { now: { ...now, cover: 'AQL/' } },
            { now: { ...now, position: 30, cover: null } },
            { now: { ...now, title: 'Two', cover: '' } },
            { now: null },
        ]);
    });

    it('should hear its buttons, and tell how the downloads go', async () => {
        const phone = open();
        const listener = vi.fn();
        const notice = { title: 'Downloading', text: '1 of 2', percent: 50 };

        phone.onPress(listener);
        phone.keep(notice);
        phone.keep(undefined);
        await vi.waitFor(() => expect(calls('on_press')).toEqual([{ pressed: { onmessage: listener } }]));
        expect(calls('keeping')).toStrictEqual([{ notice }, { notice: null }]);
    });

    it('should ask for the network of the house with the addresses that are in it', async () => {
        await open().reach(
            [
                'a=candidate:1 1 udp 2122260223 192.168.1.5 50000 typ host',
                'a=candidate:2 1 udp 1686052607 80.1.2.3 50000 typ srflx raddr 0.0.0.0 rport 0',
                'a=candidate:3 1 UDP 2122260222 fd00::5 50001 typ host',
            ].join('\r\n'),
        );

        expect(calls('near')).toStrictEqual([{ addresses: ['192.168.1.5', 'fd00::5'] }]);
    });

    it('should talk through the car when nobody has opened the app', async () => {
        vi.stubGlobal('isTauri', undefined);
        const said: unknown[] = [];
        let hear: (event: { data: string }) => void;
        vi.stubGlobal('surcoCar', {
            postMessage: (text: string) => said.push(JSON.parse(text)),
            addEventListener: (_: string, listener: typeof hear) => (hear = listener),
        });
        const phone = open();
        const listener = vi.fn();

        phone.onPress(listener);
        phone.play(now, '/cover');
        await phone.reach('a=candidate:1 1 udp 1 192.168.1.5 50000 typ host');
        await vi.waitFor(() => expect(said).toContainEqual({ type: 'playing', now: { ...now, cover: 'AQL/' } }));
        hear!({ data: JSON.stringify({ type: 'press', action: 'pause' }) });
        hear!({ data: JSON.stringify({ type: 'press', action: 'seek', seconds: 5 }) });
        hear!({ data: JSON.stringify({ type: 'browse', id: 1 }) });
        expect(listener.mock.calls).toStrictEqual([
            [{ action: 'pause', seconds: null }],
            [{ action: 'seek', seconds: 5 }],
        ]);
        expect(invoke).not.toHaveBeenCalled();
    });

    it('should do nothing anywhere else', async () => {
        vi.stubGlobal('navigator', { userAgent: 'Linux' });
        const phone = open();

        phone.play(now);
        await phone.reach('a=candidate:1 1 udp 1 192.168.1.5 50000 typ host');
        expect(invoke).not.toHaveBeenCalled();
    });
});
