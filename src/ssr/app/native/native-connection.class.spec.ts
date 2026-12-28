import { invoke } from '@tauri-apps/api/core';

import { ConnectionBlockedError, ConnectionLostError, PartError } from '@litline/vitral/transfer';

import { NativeConnection } from './native-connection.class';

vi.mock('@tauri-apps/api/core', () => ({
    invoke: vi.fn(),
    Channel: class {
        constructor(public readonly onmessage: (bytes: number) => void) {}
    },
}));

describe('NativeConnection', () => {
    const access = vi.fn(async (device: string) => ({ id: 'node', addresses: [], relays: [], ticket: `for ${device}` }));
    const answers: Record<string, (values: never, options?: { headers?: Record<string, string> }) => unknown> = {};
    let alive = false;

    beforeEach(() => {
        alive = false;
        access.mockClear();
        Object.assign(answers, {
            device: () => 'device',
            round_trip: () => (alive ? 12 : Promise.reject({ code: 'LOST' })),
            connect: () => void (alive = true),
            get: ({ length }: { length: number }) => new ArrayBuffer(length),
            load: () => undefined,
            put: ({ moved }: { moved: { onmessage(bytes: number): void } }) => moved.onmessage(3),
            cancel: () => undefined,
        });
        vi.mocked(invoke)
            .mockReset()
            .mockImplementation(async (command, values, options) => answers[command](values as never, options as never) as never);
    });

    it('should connect once, and move the parts', async () => {
        const [one] = await Promise.all([NativeConnection.open(access), NativeConnection.open(access)]);
        await NativeConnection.open(access);
        expect(access).toHaveBeenCalledExactlyOnceWith('device');
        expect(invoke).toHaveBeenCalledWith(
            'connect',
            { node: { id: 'node', addresses: [], relays: [] }, ticket: 'for device' },
            undefined,
        );

        const onBytes = vi.fn();
        await expect(one.get({ token: 't', part: 1, onBytes }, 5)).resolves.toHaveLength(5);
        await one.put({ token: 't', part: 2, onBytes }, new Uint8Array([1, 2, 3]));
        expect(onBytes.mock.calls).toStrictEqual([[5], [3]]);
        const { lane } = vi.mocked(invoke).mock.calls.find(([command]) => command === 'get')![1] as { lane: string };
        expect(invoke).toHaveBeenCalledWith('load', new Uint8Array([1, 2, 3]), { headers: { lane } });
        await expect(one.roundTrip()).resolves.toBe(12);
    });

    it.each([
        ['LOST', ConnectionLostError],
        ['BLOCKED', ConnectionBlockedError],
        ['NOT_FOUND', PartError],
    ])('should say %s as the ones of the browsers do', async (code, error) => {
        const one = await NativeConnection.open(access);
        answers['get'] = () => Promise.reject({ code });

        await expect(one.get({ token: 't', part: 0, onBytes: vi.fn() }, 1)).rejects.toBeInstanceOf(error);
    });

    it('should stop what is moving when it is closed', async () => {
        const one = await NativeConnection.open(access);
        answers['get'] = () => new Promise(() => {});
        void one.get({ token: 't', part: 0, onBytes: vi.fn() }, 1);
        one.close();
        await vi.waitFor(() => expect(invoke).toHaveBeenCalledWith('cancel', { lane: expect.any(String) }, undefined));

        await expect(one.get({ token: 't', part: 0, onBytes: vi.fn() }, 1)).rejects.toBeInstanceOf(ConnectionLostError);
    });
});
