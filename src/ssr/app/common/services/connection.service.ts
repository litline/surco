import { DOCUMENT } from '@angular/common';
import { inject, Injectable, signal } from '@angular/core';

import { ConnectionBlockedError, Doors, IConnection, RtcConnection } from '@litline/vitral/transfer';

import { isApp } from '../../native/is-app.function';
import { Phone } from '../../native/phone.service';
import type { RelayConnection } from '../../relay/relay-connection.class';

import { CommonTokens } from '../common.tokens';

/**
 * Direct connections that do not open, one after the other, until the relay is used. Out of 8, one fails by bad luck, and
 * the public relays of iroh give 43 KB/s to everybody together: less than what a song in FLAC needs
 */
const BLOCKED_AFTER = 3;
/** ms until a direct connection is tried again, while the relay goes on */
const AGAIN = 60_000;

/** Opens connections with the transfer service of Vitral. Surco only puts them in contact */
@Injectable({ providedIn: 'root' })
export class ConnectionService {
    private readonly api = inject(CommonTokens.API);
    private readonly phone = inject(Phone);
    private asking?: Promise<string[]>;
    /** Direct connections that did not open since the last one that did */
    private failures = 0;
    private readonly slow = signal(false);
    private readonly relays = new Set<RelayConnection>();
    /** For the networks that give each call another port, as some of phones do */
    private readonly doors = new Doors();
    private trying?: ReturnType<typeof setInterval>;

    /** This network does not let connect directly: what arrives does it through a relay, and slowly */
    public readonly relayed = this.slow.asReadonly();

    constructor() {
        // It may be another network
        inject(DOCUMENT).defaultView?.addEventListener('online', () => this.leaveRelay());
    }

    /** `relay`, if it can be slow. Uploads can not: they would take hours, and from everybody else */
    public async open(relay = false): Promise<IConnection> {
        const rtc = typeof RTCPeerConnection !== 'undefined';

        // The window of Linux
        if (isApp() && !rtc) {
            const { NativeConnection } = await import('../../native/native-connection.class');

            return NativeConnection.open((device) => this.api.connections.node(device));
        }

        if (!relay || (rtc && this.failures < BLOCKED_AFTER)) {
            return this.openDirect();
        }

        return this.openRelay();
    }

    /** Its bytes go through a relay */
    public isRelayed(connection: IConnection) {
        return this.relays.has(connection as RelayConnection);
    }

    /** To find the addresses of this device from the outside */
    public async stunUrls() {
        try {
            return await (this.asking ??= this.api.connections.settings().then(({ stunUrls }) => stunUrls));
        } catch (error) {
            this.asking = undefined;
            throw error;
        }
    }

    private async openDirect() {
        try {
            const connection = await RtcConnection.open(
                await this.stunUrls(),
                async (sdp) => {
                    const { sdp: answer } = await this.api.connections.connect(sdp);

                    await this.phone.reach(answer);

                    return answer;
                },
                this.doors,
            );

            this.leaveRelay();

            return connection;
        } catch (error) {
            // When Surco or Vitral do not answer, it says nothing of the network
            if (error instanceof ConnectionBlockedError) {
                this.failures++;
            }

            throw error;
        }
    }

    private async openRelay() {
        const { RelayConnection } = await import('../../relay/relay-connection.class');
        const connection = await RelayConnection.open((endpoint) => this.api.connections.node(endpoint));

        this.relays.add(connection);
        this.slow.set(true);
        this.trying ??= setInterval(() => void this.tryDirect(), AGAIN);

        return connection;
    }

    /** Without making anybody wait for it */
    private async tryDirect() {
        this.relays.forEach((relay) => relay.closed && this.relays.delete(relay));

        if (!this.relays.size) {
            clearInterval(this.trying);
            this.trying = undefined;
        } else if (typeof RTCPeerConnection !== 'undefined') {
            await this.openDirect().then(
                (connection) => connection.close(),
                () => {},
            );
        }
    }

    /** What was going through it opens again, now directly */
    private leaveRelay() {
        this.failures = 0;
        this.slow.set(false);
        clearInterval(this.trying);
        this.trying = undefined;
        this.relays.forEach((relay) => relay.close());
        this.relays.clear();
    }
}
