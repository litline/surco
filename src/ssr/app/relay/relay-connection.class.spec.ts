import { ConnectionBlockedError, ConnectionLostError, PartError } from '@litline/vitral/transfer';

import { RelayConnection } from './relay-connection.class';

const client = {
    id: 'page',
    alive: false,
    connect: vi.fn(),
    get: vi.fn(),
    put: vi.fn(),
    roundTrip: () => 40,
    close: vi.fn(),
};

describe('RelayConnection', () => {
    const access = vi.fn(async (id: string) => ({
        ...{ id: 'node', relay: 'https://relay', addresses: [], relays: [] },
        ticket: `for ${id}`,
    }));
    const request = (onBytes = vi.fn()) => ({ token: 'token', part: 2, onBytes });
    const lanes: RelayConnection[] = [];
    const open = async () => {
        const lane = await RelayConnection.open(access);
        lanes.push(lane);

        return lane;
    };

    beforeEach(() => {
        RelayConnection.load = async () =>
            ({
                default: vi.fn(),
                Client: class {
                    constructor() {
                        return client;
                    }
                },
            }) as never;
        client.alive = false;
        client.connect.mockReset().mockImplementation(async () => void (client.alive = true));
        client.close.mockReset().mockImplementation(() => void (client.alive = false));
        client.get.mockReset();
        access.mockClear();
    });
    afterEach(() => lanes.splice(0).forEach((lane) => lane.close()));

    it('should connect once for all, and close with the last one', async () => {
        const [one, other] = await Promise.all([open(), open()]);
        await open();

        expect(access).toHaveBeenCalledExactlyOnceWith('page');
        expect(client.connect).toHaveBeenCalledExactlyOnceWith('node', 'https://relay', [], 'for page');
        await expect(one.roundTrip()).resolves.toBe(40);
        one.close();
        other.close();
        expect(client.close).not.toHaveBeenCalled();
        lanes[2].close();
        expect(client.close).toHaveBeenCalledOnce();
        await expect(one.get(request(), 3)).rejects.toBeInstanceOf(ConnectionLostError);
    });

    it('should move the parts, and stop when nobody waits', async () => {
        const lane = await open();
        const { onBytes, ...rest } = request();
        client.get.mockImplementation(async (_token, _part, length, moved) => {
            expect(moved(length)).toBe(true);
            lane.close();
            expect(moved(length)).toBe(false);

            return new Uint8Array(length);
        });
        await expect(lane.get({ ...rest, onBytes }, 3)).resolves.toHaveLength(3);
        expect(onBytes).toHaveBeenCalledExactlyOnceWith(3);

        const other = await open();
        client.put.mockImplementation(async (_token, _part, bytes, moved) => void moved(bytes.length));
        await other.put(request(onBytes), new Uint8Array(5));
        expect(onBytes).toHaveBeenLastCalledWith(5);
    });

    it.each([
        ['LOST', ConnectionLostError],
        ['BLOCKED', ConnectionBlockedError],
        ['FORBIDDEN', PartError],
        [new RangeError(), RangeError],
    ])('should say what happened with %s', async (error, type) => {
        const lane = await open();
        client.get.mockRejectedValue(error);

        await expect(lane.get(request(), 3)).rejects.toBeInstanceOf(type);
    });

    it('should not stay halfway when it can not connect', async () => {
        client.connect.mockRejectedValueOnce('BLOCKED');
        await expect(open()).rejects.toBeInstanceOf(ConnectionBlockedError);
        expect(client.close).toHaveBeenCalledOnce();

        access.mockResolvedValueOnce({ id: 'node', addresses: [], relays: [], ticket: '' } as never);
        await expect(open()).rejects.toBeInstanceOf(ConnectionBlockedError);
        await expect(open()).resolves.toBeDefined();
    });
});
