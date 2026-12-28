import { inject, Injectable } from '@angular/core';

import { DOCUMENT } from '@angular/common';

import { SongLoader } from './song-loader.class';

/** How long the first song waits for the worker, in ms */
const PATIENCE = 3000;

interface IQuestion {
    type?: string;
    song: string;
    from: number;
}

/**
 * The address that an `<audio>` plays. `sw.js` answers it by pieces and asks this page for them. Where it can not be,
 * the song has to arrive whole before it plays
 */
@Injectable({ providedIn: 'root' })
export class AudioSource {
    private readonly worker = inject(DOCUMENT).defaultView?.navigator.serviceWorker as ServiceWorkerContainer | undefined;
    private readonly blobs = new Map<string, string>();
    private ready?: Promise<unknown>;

    /** Only once, in the browser */
    public serve(loader: SongLoader) {
        this.worker?.addEventListener('message', ({ data, ports: [port] }: MessageEvent<IQuestion>) => {
            if (data?.type === 'audio') {
                loader.read(data.song, data.from).then(
                    (piece) => port.postMessage(piece),
                    (error: unknown) => port.postMessage({ error: String(error) }),
                );
            }
        });
        this.ready = this.worker?.register('/sw.js', { updateViaCache: 'none' }).then(
            () => {
                // To open without network
                void this.worker!.ready.then(({ active }) => active?.postMessage({ type: 'app' }));

                return this.controlled();
            },
            () => {},
        );
    }

    public async of(id: string, loader: SongLoader) {
        await this.ready;

        if (this.worker?.controller) {
            return `/audio/${id}`;
        }

        const address = this.blobs.get(id) ?? URL.createObjectURL(await loader.whole(id));

        this.blobs.set(id, address);

        return address;
    }

    /** The addresses of songs that will not play now */
    public keep(ids: string[]) {
        this.blobs.forEach((address, id) => {
            if (!ids.includes(id)) {
                URL.revokeObjectURL(address);
                this.blobs.delete(id);
            }
        });
    }

    /** The first time, it takes the page a moment after being installed. After a forced reload, it never does */
    private controlled() {
        return (
            this.worker!.controller ??
            new Promise((resolve) => {
                this.worker!.addEventListener('controllerchange', resolve, { once: true });
                setTimeout(resolve, PATIENCE);
            })
        );
    }
}
