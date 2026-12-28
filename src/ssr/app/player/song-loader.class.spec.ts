import { ConnectionLostError, IConnection, PartError } from '@litline/vitral/transfer';

import { TrackDownload } from '@package';

import { SongLoader } from './song-loader.class';

const PART = 10;

describe('SongLoader', () => {
    const later = () => new Date(Date.now() + 3_600_000).toISOString();
    const pass = vi.fn<(song: string) => Promise<TrackDownload>>();
    const get = vi.fn<IConnection['get']>();
    const open = vi.fn();
    const onState = vi.fn();
    /** The parts asked for, in order: `one 0` */
    const asked: string[] = [];
    let loader: SongLoader;

    const until = (check: () => void) => vi.waitFor(check, { interval: 1 });
    const bytesOf = (song: string, length = 35) => Uint8Array.from({ length }, (_, index) => song.charCodeAt(0) + index);

    beforeEach(() => {
        asked.length = 0;
        pass.mockImplementation(async (song) => ({
            ...{ size: 35, type: 'audio/flac', partSize: PART },
            ...{ token: song, devices: 0, expiresAt: later() },
        }));
        get.mockImplementation(async ({ token, part }, length) => {
            asked.push(`${token} ${part}`);
            await Promise.resolve();

            return bytesOf(token).slice(part * PART, part * PART + length);
        });
        open.mockImplementation(async () => ({ get, close: () => {}, roundTrip: async () => undefined }));
        loader = new SongLoader({ pass, open, onState, again: 1 });
    });
    afterEach(() => loader.want([]));

    it('should bring the one that plays, and then the ones that come later, whole', async () => {
        loader.want(['a', 'b', 'c', 'a']);

        await until(() => expect(asked).toHaveLength(12));
        expect(asked.slice(0, 4)).toStrictEqual(['a 0', 'a 1', 'a 2', 'a 3']);
        expect(asked.at(-1)).toBe('c 3');
        expect(pass).toHaveBeenCalledTimes(3);
        expect(loader.reach('a', 0)).toBe(1);

        const whole = await loader.whole('b');
        expect(whole).toMatchObject({ size: 35, type: 'audio/flac' });
    });

    it('should give the bytes from any place, and say where it ends', async () => {
        loader.want(['a']);
        const { bytes, ...rest } = await loader.read('a', 13);

        expect([...bytes!]).toStrictEqual([...bytesOf('a')].slice(13, 20));
        expect(rest).toStrictEqual({ size: 35, type: 'audio/flac' });
        expect((await loader.read('a', 34)).bytes).toHaveLength(1);
        await expect(loader.read('a', 35)).resolves.toStrictEqual({ size: 35, type: 'audio/flac' });
        expect(loader.reach('unknown', 0.3)).toBe(0.3);
    });

    it('should bring first what somebody waits for', async () => {
        const free: (() => void)[] = [];
        get.mockImplementation(async ({ token, part }, length) => {
            asked.push(`${token} ${part}`);
            await new Promise<void>((resolve) => free.push(resolve));

            return bytesOf(token, 200).slice(part * PART, part * PART + length);
        });
        pass.mockImplementation(async (song) => ({
            ...{ size: 200, type: '', partSize: PART },
            ...{ token: song, devices: 0, expiresAt: later() },
        }));
        loader.want(['a']);
        await until(() => expect(asked).toHaveLength(4));

        const jumped = loader.read('a', 150);
        await new Promise((resolve) => setTimeout(resolve));
        await until(() => expect(asked).toHaveLength(4));
        free.shift()!();
        await until(() => expect(asked.at(-1)).toBe('a 15'));
        // And goes on from there
        free.shift()!();
        await until(() => expect(asked.at(-1)).toBe('a 16'));
        free.splice(0).forEach((resolve) => resolve());
        await expect(jumped).resolves.toHaveProperty('bytes');
        expect(loader.reach('a', 0.75)).toBeGreaterThanOrEqual(0.8);

        const lost = expect(loader.read('a', 100)).rejects.toThrow('not wanted');
        loader.want([]);
        await lost;
        free.splice(0).forEach((resolve) => resolve());
    });

    it('should ask for another permission when the one it has is old', async () => {
        get.mockRejectedValueOnce(new PartError('FORBIDDEN'));
        loader.want(['a']);

        await until(() => expect(asked).toHaveLength(4));
        expect(pass).toHaveBeenCalledTimes(2);

        pass.mockResolvedValue({ size: 35, type: '', partSize: PART, token: 'b', devices: 0, expiresAt: new Date().toISOString() });
        loader.want(['b']);
        await until(() => expect(asked).toHaveLength(8));
        expect(pass.mock.calls.length).toBeGreaterThan(3);
    });

    it('should not stop for a song that is not there', async () => {
        pass.mockImplementation(async (song) => {
            if (song === 'a') {
                throw Object.assign(new Error('gone'), { status: 404 });
            }

            return { size: 35, type: '', partSize: PART, token: song, devices: 0, expiresAt: later() };
        });
        get.mockImplementation(async ({ token, part }, length) => {
            if (token === 'b') {
                throw new PartError('NOT_FOUND');
            }

            asked.push(`${token} ${part}`);
            return bytesOf(token).slice(part * PART, part * PART + length);
        });
        loader.want(['a', 'b', 'c']);

        await expect(loader.read('a', 0)).rejects.toMatchObject({ status: 404 });
        await until(() => expect(asked).toHaveLength(4));
        await until(() => expect(loader.failureOf('b')).toMatchObject({ code: 'NOT_FOUND' }));
        expect(loader.failureOf('a')).toMatchObject({ status: 404 });
        expect(loader.failureOf('c')).toBeUndefined();
    });

    it('should go on after losing the connection, or without network', async () => {
        pass.mockRejectedValueOnce(new TypeError('fetch failed'));
        get.mockRejectedValueOnce(new ConnectionLostError());
        loader.want(['a']);

        await until(() => expect(asked).toHaveLength(4));
        loader.wake();
        expect(loader.failureOf('a')).toBeUndefined();
        expect(open.mock.calls.length).toBeGreaterThan(1);
    });

    it('should play what this device keeps, and bring it again if it is damaged', async () => {
        const part = vi.fn(async (index: number) => bytesOf('a').slice(index * PART, (index + 1) * PART));
        const find = vi.fn(async (id: string) => (id === 'a' ? { size: 35, type: 'kept', partSize: PART, part } : undefined));
        loader = new SongLoader({ pass, open, onState, find, again: 1 });
        loader.want(['a', 'b']);

        await until(() => expect(asked).toStrictEqual(['b 0', 'b 1', 'b 2', 'b 3']));
        expect(loader.reach('a', 0)).toBe(1);
        const { bytes, ...rest } = await loader.read('a', 13);
        expect([...bytes!]).toStrictEqual([...bytesOf('a')].slice(13, 20));
        expect(rest).toStrictEqual({ size: 35, type: 'kept' });
        await expect(loader.whole('a')).resolves.toMatchObject({ size: 35, type: 'kept' });
        expect(pass).toHaveBeenCalledTimes(1);

        part.mockRejectedValue(new Error('damaged'));
        await expect(loader.read('a', 0)).resolves.toMatchObject({ size: 35 });
        expect(asked).toContain('a 0');
    });

    it('should give what arrives whole to be kept, after what plays', async () => {
        const keep = vi.fn(async () => {});
        loader = new SongLoader({ pass, open, onState, keep, again: 1 });
        loader.bring(['c']);
        loader.want(['a']);

        await until(() => expect(keep).toHaveBeenCalledTimes(2));
        const [song, file, parts] = keep.mock.calls.at(-1) as unknown as [string, object, Uint8Array[]];
        expect(song).toBe('c');
        expect(file).toMatchObject({ size: 35, partSize: PART });
        expect(parts.map(({ length }) => length)).toStrictEqual([10, 10, 10, 5]);
        // It was only being listened to, and now somebody asks for it
        loader.bring(['a']);
        expect(keep).toHaveBeenLastCalledWith('a', expect.anything(), expect.anything());
        expect(loader.reach('c', 0)).toBe(0);
        loader.bring([]);
    });

    it('should say that the session is over', async () => {
        open.mockRejectedValue(Object.assign(new Error('Who are you?'), { status: 401 }));
        loader.want(['a']);

        await expect(loader.read('a', 0)).rejects.toMatchObject({ status: 401 });
        expect(loader.failureOf('a')).toMatchObject({ status: 401 });
    });

    describe('with other devices', () => {
        const gave: string[] = [];
        const giver = (song: string, give = async (part: number) => bytesOf(song).slice(part * PART, (part + 1) * PART)) => ({
            close: vi.fn(),
            get: vi.fn(async (part: number) => {
                const bytes = await give(part);
                gave.push(`${song} ${part}`);

                return bytes;
            }),
        });
        const help = vi.fn();
        const arrived = vi.fn();
        const whole = vi.fn();
        const keep = vi.fn(async () => {});

        beforeEach(() => {
            gave.length = 0;
            [help, arrived, whole, keep].forEach((one) => one.mockReset());
            loader = new SongLoader({ pass, open, onState, keep, helps: () => true, help, arrived, whole, again: 1 });
        });

        it('should take from them what does not have to be now', async () => {
            const givers = ['a', 'b', 'c'].map((song) => giver(song));
            givers.forEach((one) => help.mockResolvedValueOnce(one));
            loader.want(['a', 'b', 'c']);

            await until(() => expect(keep).toHaveBeenCalledTimes(3));
            expect(gave).toHaveLength(12);
            expect(asked).toHaveLength(0);
            expect(arrived).toHaveBeenCalledWith(10);
            expect(whole).not.toHaveBeenCalled();
            await until(() => givers.forEach(({ close }) => expect(close).toHaveBeenCalled()));
        });

        it('should ask the server for what somebody waits for, meanwhile', async () => {
            let find!: (one?: object) => void;
            help.mockReturnValueOnce(new Promise((resolve) => (find = resolve)));
            loader.want(['a']);

            await expect(loader.read('a', 0)).resolves.toHaveProperty('bytes');
            expect(asked).toStrictEqual(['a 0']);
            find(giver('a'));
            await until(() => expect(gave).toStrictEqual(['a 1', 'a 2', 'a 3']));
        });

        it('should go on with the server when the device leaves', async () => {
            help.mockResolvedValueOnce(
                giver('a', async (part) => {
                    if (part === 1) {
                        throw new Error('gone');
                    }

                    return bytesOf('a').slice(part * PART, (part + 1) * PART);
                }),
            );
            loader.want(['a']);
            await until(() => expect(asked).toStrictEqual(['a 1', 'a 2', 'a 3']));
            await until(() => expect(keep).toHaveBeenCalledOnce());

            // Nobody has it in the end
            help.mockResolvedValue(undefined);
            loader.want(['b']);
            await until(() => expect(whole).toHaveBeenCalledExactlyOnceWith('b', expect.anything(), expect.anything()));
        });

        it('should not make anybody wait for a slow one', async () => {
            const slow = giver('a', () => new Promise(() => {}));
            help.mockResolvedValueOnce(slow);
            loader.want(['a']);
            await until(() => expect(slow.get).toHaveBeenCalledOnce());

            await expect(loader.read('a', 0)).resolves.toHaveProperty('bytes');
            expect(asked).toStrictEqual(['a 0']);
            loader.want([]);
            expect(slow.close).toHaveBeenCalled();
        });
    });
});
