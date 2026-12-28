import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, untracked } from '@angular/core';

import { LlTheme } from '@litline/design/core';

import { isPhoneApp } from './is-app.function';

export interface IPlaying {
    title: string;
    artist: string;
    album: string;
    playing: boolean;
    /** Seconds */
    position: number;
    duration: number;
}

export interface IPress {
    action: 'next' | 'pause' | 'play' | 'previous' | 'seek';
    seconds: number | null;
}

export interface INotice {
    title: string;
    text: string;
    /** From 0 to 100 */
    percent: number;
}

/** Candidates of WebRTC that are of the machine itself: `candidate:1 1 udp 2122 192.168.1.5 5000 typ host` */
const HOSTS = /^a=candidate:\S+ \d+ udp \d+ (\S+) \d+ typ host/gim;

/**
 * What only the app of Android does (`native/android`): the lock screen, going on when it is not seen, and the colours
 * around the page. In any other place it does nothing
 */
@Injectable({ providedIn: 'root' })
export class Phone {
    public readonly here = isPhoneApp();

    private readonly document = inject(DOCUMENT);
    /** One after the other: what plays now can not arrive before what played then */
    private last: Promise<unknown> = Promise.resolve();
    private cover?: string;

    constructor() {
        if (this.here) {
            const theme = inject(LlTheme);

            effect(() => {
                const dark = theme.scheme() === 'dark';

                untracked(() => this.call('theme', { dark }));
            });
        }
    }

    /** What the lock screen shows. The cover is the address of an image of ours. Nothing takes the lock screen away */
    public play(now: IPlaying | undefined, cover?: string) {
        this.call('playing', async () => {
            if (!now) {
                this.cover = undefined;

                return { now: null };
            }

            // It is only sent once for each song
            const news = cover !== this.cover;

            this.cover = cover;

            return { now: { ...now, cover: news ? await this.read(cover) : null } };
        });
    }

    public onPress(listener: (press: IPress) => void) {
        void this.core().then(({ Channel }) => this.call('on_press', { pressed: new Channel<IPress>(listener) }));
    }

    /** The app is not stopped while there is something to download. Nothing takes the notice away */
    public keep(notice: INotice | undefined) {
        this.call('keeping', { notice: notice ?? null });
    }

    /** Android asks its user before letting the app reach what is in the same network */
    public async reach(sdp: string) {
        if (this.here) {
            const { invoke } = await this.core();

            await invoke('near', { addresses: [...sdp.matchAll(HOSTS)].map(([, address]) => address) }).catch(() => {});
        }
    }

    private core() {
        return import('@tauri-apps/api/core');
    }

    private call(command: string, values: Record<string, unknown> | (() => Promise<Record<string, unknown>>)) {
        if (!this.here) {
            return;
        }

        this.last = this.last
            .then(async () => {
                const { invoke } = await this.core();

                await invoke(command, typeof values === 'function' ? await values() : values);
            })
            // Without it, everything else goes on
            .catch(() => {});
    }

    /** In base64: Android can not ask for it, because it has no session. Without cover, there is none */
    private async read(address?: string) {
        if (!address) {
            return '';
        }

        try {
            const response = await this.document.defaultView!.fetch(address);
            const bytes = new Uint8Array(await response.arrayBuffer());

            return response.ok ? btoa(bytes.reduce((text, byte) => text + String.fromCharCode(byte), '')) : '';
        } catch {
            return '';
        }
    }
}
