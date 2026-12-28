import { inject, Injectable } from '@angular/core';

import { IConnection, RtcConnection } from '@litline/vitral/transfer';

import { isApp } from '../../native/is-app.function';
import { Phone } from '../../native/phone.service';

import { CommonTokens } from '../common.tokens';

/** Opens direct connections with the transfer service of Vitral. Surco only puts them in contact */
@Injectable({ providedIn: 'root' })
export class ConnectionService {
    private readonly api = inject(CommonTokens.API);
    private readonly phone = inject(Phone);
    private stunUrls?: Promise<string[]>;

    public async open(): Promise<IConnection> {
        // The window of Linux
        if (isApp() && typeof RTCPeerConnection === 'undefined') {
            const { NativeConnection } = await import('../../native/native-connection.class');

            return NativeConnection.open((device) => this.api.connections.node(device));
        }

        try {
            this.stunUrls ??= this.api.connections.settings().then(({ stunUrls }) => stunUrls);

            return await RtcConnection.open(await this.stunUrls, async (sdp) => {
                const { sdp: answer } = await this.api.connections.connect(sdp);

                await this.phone.reach(answer);

                return answer;
            });
        } catch (error) {
            this.stunUrls = undefined;
            throw error;
        }
    }
}
