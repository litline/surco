import { inject, Injectable, Signal, signal } from '@angular/core';

import { QueueState } from '@litline/vitral/transfer';

import { CommonTokens } from '@common/common.tokens';
import { ConnectionService } from '@common/services/connection.service';

import { DeviceStore } from '../device/device.store';

import { SongLoader } from './song-loader.class';

interface IRefused {
    id: string;
    error: unknown;
}

/** The only one that brings songs: what plays and what is kept share the connections */
@Injectable({ providedIn: 'root' })
export class LoaderService extends SongLoader {
    /** How it goes with the transfer service */
    public readonly state: Signal<QueueState>;
    /** The last one that could not be asked for, and why */
    public readonly refused: Signal<IRefused | undefined>;

    constructor() {
        const api = inject(CommonTokens.API);
        const connection = inject(ConnectionService);
        const device = inject(DeviceStore);
        const state = signal<QueueState>('idle');
        const refused = signal<IRefused | undefined>(undefined);

        super({
            pass: (id) => api.songs.download(id),
            open: () => connection.open(),
            onState: (now) => state.set(now),
            find: (id) => device.open(id),
            keep: (id, file, parts) => device.keep(id, file, parts),
            refused: (id, error) => refused.set({ id, error }),
        });
        this.state = state.asReadonly();
        this.refused = refused.asReadonly();
    }
}
