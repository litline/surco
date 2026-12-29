import { TestBed } from '@angular/core/testing';

import { AudioSource } from './audio-source.service';
import { SongLoader } from './song-loader.class';

describe('AudioSource', () => {
    const getWorker = () =>
        Object.assign(new EventTarget(), {
            controller: null as object | null,
            register: vi.fn(async () => ({})),
            ready: Promise.resolve({ active: { postMessage: keepApp } }),
        });
    const keepApp = vi.fn();
    let worker: ReturnType<typeof getWorker>;
    const loader = { read: vi.fn(), whole: vi.fn(async () => new Blob(['x'])) };
    const asLoader = loader as unknown as SongLoader;
    let source: AudioSource;

    beforeEach(() => {
        worker = getWorker();
        keepApp.mockClear();
        Object.defineProperty(navigator, 'serviceWorker', { value: worker, configurable: true });
        URL.createObjectURL = vi.fn(() => 'blob:song');
        URL.revokeObjectURL = vi.fn();
        source = TestBed.inject(AudioSource);
    });
    afterEach(() => {
        vi.useRealTimers();
        Reflect.deleteProperty(navigator, 'serviceWorker');
    });

    it('should give the address that the worker answers, once it is there', async () => {
        source.serve(asLoader);
        const address = source.of('one', asLoader);
        await Promise.resolve();
        worker.controller = {};
        worker.dispatchEvent(new Event('controllerchange'));

        await expect(address).resolves.toBe('/audio/one');
        expect(worker.register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });
        // To open without network the next time
        await vi.waitFor(() => expect(keepApp).toHaveBeenCalledExactlyOnceWith({ type: 'app' }));

        // And again when somebody comes back later, so a new version is already here the next time
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60_000);
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(() => expect(keepApp).toHaveBeenCalledTimes(2));
        vi.restoreAllMocks();
    });

    it('should answer what the worker asks for', async () => {
        source.serve(asLoader);
        const port = { postMessage: vi.fn() };
        const ask = (data: object) =>
            worker.dispatchEvent(Object.assign(new Event('message'), { data, ports: [port] }));

        loader.read.mockResolvedValue({ size: 3, type: '' });
        ask({ type: 'audio', song: 'one', from: 7 });
        await vi.waitFor(() => expect(port.postMessage).toHaveBeenCalledWith({ size: 3, type: '' }));
        expect(loader.read).toHaveBeenCalledWith('one', 7);
        loader.read.mockRejectedValue(new Error('gone'));
        ask({ type: 'audio', song: 'one', from: 7 });
        await vi.waitFor(() => expect(port.postMessage).toHaveBeenLastCalledWith({ error: 'Error: gone' }));
        ask({ type: 'other' });
        expect(loader.read).toHaveBeenCalledTimes(2);
    });

    it('should play it whole when there is no worker', async () => {
        vi.useFakeTimers();
        source.serve(asLoader);
        const address = source.of('one', asLoader);
        await vi.advanceTimersByTimeAsync(3001);

        await expect(address).resolves.toBe('blob:song');
        await source.of('one', asLoader);
        expect(loader.whole).toHaveBeenCalledOnce();
        source.keep(['one']);
        expect(URL.revokeObjectURL).not.toHaveBeenCalled();
        source.keep([]);
        expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:song');
    });

    it('should not wait for a worker that can not be installed', async () => {
        worker.register.mockRejectedValue(new Error('no'));
        source.serve(asLoader);
        await expect(source.of('one', asLoader)).resolves.toBe('blob:song');
    });
});
