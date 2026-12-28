import { ConnectionBlockedError, ConnectionLostError, IConnection, IPartRequest, PartError } from '@litline/vitral/transfer';

import { NodeAccess } from '@package';

import type { Client } from './wasm/relay';

type Bytes = Uint8Array<ArrayBuffer>;
/** `access` asks Surco for the permission of this page */
type AskAccess = (endpoint: string) => Promise<NodeAccess>;

/** The relay says what happened with a word (`native/relay/src/lib.rs`) */
async function call<T>(work: Promise<T>) {
    try {
        return await work;
    } catch (error) {
        switch (error) {
            case 'LOST':
                throw new ConnectionLostError();
            case 'BLOCKED':
                throw new ConnectionBlockedError();
            default:
                throw typeof error === 'string' ? new PartError(error as PartError['code']) : error;
        }
    }
}

/**
 * The same as `RtcConnection`, for the networks where WebRTC does not open: everything goes as if it were a web, through a
 * public relay of iroh that can not read it. It is slower, and those relays promise nothing. All of them share one
 * connection, which is closed with the last one
 */
export class RelayConnection implements IConnection {
    /** Only whoever needs it downloads it */
    public static load = () => import('./wasm/relay');

    private static client?: Client;
    private static connecting?: Promise<Client>;
    private static readonly lanes = new Set<RelayConnection>();

    private ended = false;

    private constructor(private readonly client: Client) {}

    public static async open(access: AskAccess) {
        const client = this.client?.alive
            ? this.client
            : await (this.connecting ??= this.connect(access).finally(() => (this.connecting = undefined)));
        const lane = new RelayConnection(client);

        this.lanes.add(lane);

        return lane;
    }

    private static async connect(access: AskAccess) {
        const { default: load, Client: Relay } = await this.load();

        await load({ module_or_path: new URL('relay.wasm', document.baseURI) });

        const client = new Relay();
        const { id, relay, relays, ticket } = await access(client.id);

        if (!relay) {
            throw new ConnectionBlockedError();
        }

        try {
            await call(client.connect(id, relay, relays, ticket));
        } catch (error) {
            client.close();
            throw error;
        }

        this.client = client;

        return client;
    }

    public get({ token, part, onBytes }: IPartRequest, length: number) {
        return this.move(() => this.client.get(token, part, length, (count: number) => this.moved(count, onBytes))) as Promise<Bytes>;
    }

    public put({ token, part, onBytes }: IPartRequest, data: Bytes) {
        return this.move(() => this.client.put(token, part, data, (count: number) => this.moved(count, onBytes)));
    }

    public async roundTrip() {
        return this.client.roundTrip();
    }

    public get closed() {
        return this.ended;
    }

    public close() {
        this.ended = true;
        RelayConnection.lanes.delete(this);

        if (![...RelayConnection.lanes].some(({ client }) => client === this.client)) {
            this.client.close();
        }
    }

    /** With `false`, it stops */
    private moved(count: number, tell: (count: number) => void) {
        if (!this.closed) {
            tell(count);
        }

        return !this.closed;
    }

    private move<T>(work: () => Promise<T>) {
        return this.closed ? Promise.reject(new ConnectionLostError()) : call(work());
    }
}
