import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { DeviceStore } from '../../device/device.store';

import { SessionStore } from './session.store';

describe('SessionStore', () => {
    const api = getApi();
    let store: SessionStore;

    beforeEach(() => {
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        store = TestBed.inject(SessionStore);
    });

    it.each([
        ['ready', () => api.me.mockResolvedValue(ADA_ME)],
        [
            'forbidden',
            () => api.me.mockResolvedValue({ ...ADA_ME, permissions: [] }),
        ],
        ['anonymous', () => api.me.mockRejectedValue({ status: 401 })],
        ['error', () => api.me.mockRejectedValue({ status: 503 })],
    ])('should be %s', async (state, prepare) => {
        prepare();
        await store.load();

        expect(store.state()).toBe(state);
    });

    it('should know who keeps the catalogue', async () => {
        api.me.mockResolvedValue(ADA_ME);
        await store.refresh();
        expect(store.curates()).toBe(true);

        api.me.mockResolvedValue({ ...ADA_ME, permissions: ['use'] });
        await store.refresh();
        expect(store.curates()).toBe(false);
    });

    it('should keep what it knows when the network fails for a moment', async () => {
        api.me.mockResolvedValue(ADA_ME);
        await store.load();
        api.me.mockRejectedValue(new TypeError('fetch failed'));
        await store.refresh();
        expect(store.me()).toStrictEqual(ADA_ME);
        expect(store.offline()).toBe(true);

        api.me.mockRejectedValue({ status: 401 });
        await store.refresh();
        expect(store.state()).toBe('anonymous');
    });

    it('should let in without network whoever this device knows, only to listen', async () => {
        const device = TestBed.inject(DeviceStore);
        const last = vi.spyOn(device, 'last').mockResolvedValue({ ...ADA_ME, permissions: ['use'] });
        const enter = vi.spyOn(device, 'enter');
        vi.useFakeTimers();
        api.me.mockReturnValue(new Promise(() => {}));
        const loaded = store.load();
        // There is signal, but nothing arrives
        await vi.advanceTimersByTimeAsync(4000);
        await loaded;
        expect(store.state()).toBe('ready');
        expect(store.offline()).toBe(true);
        expect(store.curates()).toBe(false);
        await store.load();
        expect(api.me).toHaveBeenCalledOnce();

        api.me.mockResolvedValue(ADA_ME);
        await vi.advanceTimersByTimeAsync(15_000);
        expect(store.offline()).toBe(false);
        expect(store.curates()).toBe(true);
        expect(enter).toHaveBeenCalledWith(ADA_ME);

        window.dispatchEvent(new Event('offline'));
        expect(store.offline()).toBe(true);
        window.dispatchEvent(new Event('online'));
        await vi.advanceTimersByTimeAsync(0);
        expect(store.offline()).toBe(false);
        expect(last).toHaveBeenCalledOnce();
        vi.useRealTimers();
    });

    it('should tell the device who can not listen anymore', async () => {
        const device = TestBed.inject(DeviceStore);
        const [close, wipe] = [vi.spyOn(device, 'close'), vi.spyOn(device, 'wipe')];
        api.me.mockRejectedValue({ status: 401 });
        await store.refresh();
        expect(close).toHaveBeenCalled();
        api.me.mockResolvedValue({ ...ADA_ME, permissions: [] });
        await store.refresh();
        expect(wipe).toHaveBeenCalled();
    });
});
