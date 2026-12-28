import { Channel, invoke } from '@tauri-apps/api/core';

import { ConnectionBlockedError, ConnectionLostError, IConnection, IPartRequest, PartError } from '@litline/vitral/transfer';

import { NodeAccess } from '@package';

type Bytes = Uint8Array<ArrayBuffer>;

async function call<T>(command: string, values?: Record<string, unknown> | Bytes, headers?: Record<string, string>) {
    try {
        return await invoke<T>(command, values, headers && { headers });
    } catch (error) {
        const { code } = (error ?? {}) as { code?: string };

        switch (code) {
            case 'LOST':
                throw new ConnectionLostError();
            case 'BLOCKED':
                throw new ConnectionBlockedError();
            default:
                throw code ? new PartError(code as PartError['code']) : (error as Error);
        }
    }
}

/**
 * The same as `RtcConnection`, for the window of Linux, which has no WebRTC: the app does it with QUIC
 * (`native/app/src/link.rs`). All of them share the connection that the app has
 */
export class NativeConnection implements IConnection {
    private static connecting?: Promise<void>;

    private readonly lane = crypto.randomUUID();
    private busy = false;
    private closed = false;

    /** `access` asks Surco for the permission of this device */
    public static async open(access: (device: string) => Promise<NodeAccess>) {
        await (this.connecting ??= this.connect(access).finally(() => (this.connecting = undefined)));

        return new NativeConnection();
    }

    private static async connect(access: (device: string) => Promise<NodeAccess>) {
        // It is still there: it does not need another permission
        if (await call('round_trip').then(() => true, () => false)) {
            return;
        }

        const { ticket, ...node } = await access(await call<string>('device'));

        await call('connect', { node, ticket });
    }

    public async get({ token, part, onBytes }: IPartRequest, length: number): Promise<Bytes> {
        const bytes = await this.move(() => call<ArrayBuffer>('get', { lane: this.lane, token, part, length }));

        onBytes(bytes.byteLength);

        return new Uint8Array(bytes);
    }

    public put({ token, part, onBytes }: IPartRequest, data: Bytes) {
        return this.move(async () => {
            await call('load', data, { lane: this.lane });
            await call<void>('put', { lane: this.lane, token, part, moved: new Channel<number>(onBytes) });
        });
    }

    public async roundTrip() {
        return (await call<number | null>('round_trip')) ?? undefined;
    }

    public close() {
        this.closed = true;

        if (this.busy) {
            void call('cancel', { lane: this.lane }).catch(() => {});
        }
    }

    private async move<T>(work: () => Promise<T>) {
        if (this.closed) {
            throw new ConnectionLostError();
        }

        this.busy = true;

        try {
            return await work();
        } finally {
            this.busy = false;
        }
    }
}
