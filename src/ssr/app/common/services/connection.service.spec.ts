import { TestBed } from '@angular/core/testing';
import type { MockInstance } from 'vitest';

import { ConnectionBlockedError, Doors, RtcConnection } from '@litline/vitral/transfer';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { RelayConnection } from '../../relay/relay-connection.class';

import { ConnectionService } from './connection.service';

describe('ConnectionService', () => {
    const connection = () => ({ close: vi.fn() }) as unknown as RtcConnection & RelayConnection;
    let direct: MockInstance<typeof RtcConnection.open>;
    let relay: MockInstance<typeof RelayConnection.open>;
    let api: ReturnType<typeof getApi>;
    let service: ConnectionService;

    beforeEach(() => {
        vi.useFakeTimers();
        vi.stubGlobal('RTCPeerConnection', class {});
        api = getApi();
        api.connections.settings.mockResolvedValue({ stunUrls: ['stun:one'] });
        direct = vi.spyOn(RtcConnection, 'open').mockImplementation(async () => connection());
        relay = vi.spyOn(RelayConnection, 'open').mockImplementation(async () => connection());
        TestBed.configureTestingModule({ providers: [provideAppTesting(api)] });
        service = TestBed.inject(ConnectionService);
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    /** The queue tries again by itself */
    const fail = async (times: number) => {
        direct.mockRejectedValue(new ConnectionBlockedError());

        for (let time = 0; time < times; time++) {
            await expect(service.open(true)).rejects.toBeInstanceOf(ConnectionBlockedError);
        }
    };

    it('should connect directly', async () => {
        api.connections.connect.mockResolvedValue({ sdp: 'answer' });
        expect(service.isRelayed(await service.open(true))).toBe(false);
        const [urls, connect, doors] = direct.mock.calls[0];

        expect(urls).toStrictEqual(['stun:one']);
        expect(doors).toBeInstanceOf(Doors);
        await expect(connect('offer')).resolves.toBe('answer');
    });

    it('should not go through the relay for one that did not open', async () => {
        await fail(2);
        direct.mockResolvedValueOnce(connection());
        await service.open(true);
        await fail(2);

        expect(relay).not.toHaveBeenCalled();
    });

    it('should go through the relay when the network does not let connect, until it does', async () => {
        await fail(3);
        const opened = await service.open(true);
        expect(service.isRelayed(opened)).toBe(true);
        expect(service.relayed()).toBe(true);
        // What somebody uploads would take hours
        await expect(service.open()).rejects.toBeInstanceOf(ConnectionBlockedError);

        await vi.advanceTimersByTimeAsync(60_000);
        expect(opened.close).not.toHaveBeenCalled();
        const found = connection();
        direct.mockResolvedValue(found);
        await vi.advanceTimersByTimeAsync(60_000);
        expect(opened.close).toHaveBeenCalledOnce();
        expect(found.close).toHaveBeenCalledOnce();
        expect(service.relayed()).toBe(false);
        expect(service.isRelayed(await service.open(true))).toBe(false);
    });

    it('should not go on trying when nobody uses the relay, nor in another network', async () => {
        await fail(3);
        const opened = await service.open(true);
        Object.assign(opened, { closed: true });
        const { length } = direct.mock.calls;
        await vi.advanceTimersByTimeAsync(200_000);
        expect(direct).toHaveBeenCalledTimes(length);

        window.dispatchEvent(new Event('online'));
        direct.mockResolvedValue(connection());
        expect(service.isRelayed(await service.open(true))).toBe(false);
    });

    it('should not think of the network when Surco does not answer', async () => {
        const down = Object.assign(new Error('down'), { status: 503 });
        api.connections.settings.mockRejectedValue(down);

        for (let time = 0; time < 4; time++) {
            await expect(service.open(true)).rejects.toBe(down);
        }

        expect(relay).not.toHaveBeenCalled();
        vi.stubGlobal('RTCPeerConnection', undefined);
        expect(service.isRelayed(await service.open(true))).toBe(true);
    });
});
