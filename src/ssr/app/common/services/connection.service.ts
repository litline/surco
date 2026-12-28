import { inject, Injectable } from '@angular/core';

import { RtcConnection } from '@litline/vitral/transfer';

import { CommonTokens } from '../common.tokens';

/** Opens direct connections with the transfer service of Vitral. Surco only puts them in contact */
@Injectable({ providedIn: 'root' })
export class ConnectionService {
    private readonly api = inject(CommonTokens.API);
    private stunUrls?: Promise<string[]>;

    public async open() {
        try {
            this.stunUrls ??= this.api.connections.settings().then(({ stunUrls }) => stunUrls);

            return await RtcConnection.open(await this.stunUrls, async (sdp) => {
                const { sdp: answer } = await this.api.connections.connect(sdp);

                return answer;
            });
        } catch (error) {
            this.stunUrls = undefined;
            throw error;
        }
    }
}
