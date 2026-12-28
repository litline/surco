import { DOCUMENT } from '@angular/common';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';

import { RtcConnection } from '@litline/vitral/transfer';

import { SharingReport, TrackDownload } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { ConnectionService } from '@common/services/connection.service';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../device/device.store';
import { Bytes } from '../device/interfaces/device.interface';
import { Phone } from '../native/phone.service';

import type { SongServer } from './classes/song-server.class';
import { ISongGiver, ISongOffer } from './interfaces/sharing.interface';

const CHOICE = 'surco-sharing';
const TOLD = 'surco-sharing-told';
/** ms to reach another device. Meanwhile, what is being heard comes from the server */
const PATIENCE = 8000;
/** ms until Surco is told what there is here. A record arrives song by song */
const CALM = 2000;
/** ms until it is tried again, after Surco said no */
const AGAIN = 60_000;
const REPORT = 60_000;
/** The most that Surco takes */
const MOST = 5000;

const NOTHING: SharingReport = { direct: 0, relayed: 0, shared: 0, tries: 0, reached: 0 };

/** Not in every browser. The app of Android and Chrome do */
interface INetwork extends EventTarget {
    type?: string;
    saveData?: boolean;
}

/**
 * The devices give each other the songs that they already have, so that not all of it leaves from the server. Whoever does
 * not want to give does not take either: then, no other listener gets to know its address
 */
@Injectable({ providedIn: 'root' })
export class SharingStore {
    private readonly api = inject(CommonTokens.API);
    private readonly connection = inject(ConnectionService);
    private readonly device = inject(DeviceStore);
    private readonly feedback = inject(FeedbackService);
    private readonly phone = inject(Phone);
    private readonly router = inject(Router);
    private readonly session = inject(SessionStore);
    private readonly window = inject(DOCUMENT).defaultView;

    /** Of this page. Surco only uses it to know whom to ask */
    private readonly id = crypto.randomUUID();
    /** From when somebody asks for something */
    private server?: Promise<SongServer>;
    private events?: EventSource;
    private telling?: ReturnType<typeof setTimeout>;
    private sums = { ...NOTHING };

    private readonly started = signal(false);
    /** Only one of the tabs gives */
    private readonly mine = signal(false);
    private readonly choice = signal(true);
    private readonly generous = signal(false);
    /** Changes to open the events again */
    private readonly tries = signal(0);

    /** What this person wants. On, until somebody says otherwise */
    public readonly enabled = this.choice.asReadonly();
    /** This browser can. Not the window of Linux, which has no WebRTC */
    public readonly able = signal(true);
    private readonly giving = computed(
        () =>
            this.started() &&
            this.mine() &&
            this.choice() &&
            this.generous() &&
            this.device.ready() &&
            this.session.state() === 'ready' &&
            !this.session.offline(),
    );

    constructor() {
        effect((onCleanup) => {
            this.tries();

            if (this.giving()) {
                untracked(() => this.listen());
                onCleanup(() => this.leave());
            }
        });
        effect(() => {
            this.device.kept();
            untracked(() => this.tell());
        });
    }

    /** In the browser, once it is known who listens */
    public start() {
        if (this.started() || !this.window) {
            return;
        }

        const { locks, connection } = this.window.navigator as { locks?: LockManager; connection?: INetwork };
        const look = () => this.generous.set(this.canGive(connection));

        this.choice.set(this.window.localStorage.getItem(CHOICE) !== 'off');
        this.able.set(typeof RTCPeerConnection !== 'undefined');
        look();
        connection?.addEventListener?.('change', look);

        if (locks) {
            // It is of this tab until it is closed. Then, of another one
            void locks.request('surco-sharing', () => {
                this.mine.set(true);

                return new Promise(() => {});
            });
        } else {
            this.mine.set(true);
        }

        setInterval(() => void this.report(), REPORT);
        this.window.addEventListener('pagehide', () => void this.report());
        this.started.set(true);
        this.explain();
    }

    public set(enabled: boolean) {
        this.choice.set(enabled);
        this.window?.localStorage.setItem(CHOICE, enabled ? 'on' : 'off');
    }

    /** Looks for a device that has it. Nothing when it is not worth it, or it was not possible */
    public async borrow(song: string, pass: TrackDownload): Promise<ISongGiver | undefined> {
        this.sums.tries++;

        let late = false;
        const opening = this.connection
            .stunUrls()
            .then((urls) =>
                RtcConnection.open(urls, async (offer) => {
                    const { sdp, near } = await this.api.sharing.connect(song, offer);

                    if (near) {
                        await this.phone.reach(sdp);
                    }

                    return sdp;
                }),
            )
            .then(async (connection) => {
                const { SongTaker } = await import('./classes/song-taker.class');

                return SongTaker.open(connection, song, pass);
            })
            .then((giver) => {
                // Nobody waits for it anymore
                if (late) {
                    giver.close();
                }

                return giver;
            });
        const timeout = new Promise<undefined>((resolve) => setTimeout(resolve, PATIENCE));

        try {
            const giver = await Promise.race([opening, timeout]);

            late = !giver;
            this.sums.reached += giver ? 1 : 0;

            return giver;
        } catch {
            return undefined;
        } finally {
            opening.catch(() => {});
        }
    }

    /** Somebody else has it, and it can be known that it is the same song */
    public canBorrow({ devices, print }: TrackDownload) {
        return this.started() && this.choice() && devices > 0 && !!print && this.able();
    }

    /** All of it has come from the server: Surco can know what it is, for the ones that take it from another device */
    public async vouch(song: string, { size, partSize, print }: TrackDownload, parts: Bytes[]) {
        if (!this.started() || !this.choice()) {
            return;
        }

        const { printOf } = await import('./functions/hashes-of.function');
        const mine = await printOf(size, partSize, parts);

        if (mine !== print) {
            await this.api.sharing.savePrint(song, mine).catch(() => {});
        }
    }

    /** Where some bytes came from */
    public count(from: 'direct' | 'relayed' | 'shared', bytes: number) {
        this.sums[from] += bytes;
    }

    /** It is on without having asked: whoever listens is told once, and where to turn it off */
    private explain() {
        const { localStorage } = this.window!;

        if (this.able() && this.choice() && !localStorage.getItem(TOLD)) {
            localStorage.setItem(TOLD, 'yes');
            this.feedback.done('settings.sharing.notice', {}, () => void this.router.navigate(['/settings']), 'settings.see');
        }
    }

    /** What it gives is paid by whoever has it. In a phone, only when it is known that it is not */
    private canGive({ type, saveData }: Partial<INetwork> = {}) {
        if (!this.able() || typeof EventSource === 'undefined' || saveData) {
            return false;
        }

        const phone = /android|iphone|ipad|mobile/i.test(this.window!.navigator.userAgent);

        return phone ? type === 'wifi' || type === 'ethernet' : type !== 'cellular';
    }

    private listen() {
        const events = new EventSource(`/api/sharing/events?device=${this.id}`);

        this.events = events;
        events.addEventListener('open', () => this.tell(0));
        events.addEventListener('offer', ({ data }) => void this.answer(JSON.parse(data)));
        events.addEventListener('error', () => {
            // It comes back by itself, except when Surco has said no
            if (events.readyState === EventSource.CLOSED) {
                setTimeout(() => this.tries.update((tries) => tries + 1), AGAIN);
            }
        });
    }

    private leave() {
        this.events?.close();
        this.events = undefined;
        void this.server?.then((server) => server.close());
        this.server = undefined;
    }

    private async answer(offer: ISongOffer) {
        // Whoever asks does not wait for somebody to answer Android. The next one will find it answered
        if (offer.near) {
            void this.phone.reach(offer.sdp);
        }

        this.server ??= import('./classes/song-server.class').then(
            ({ SongServer }) =>
                new SongServer({
                    find: (song) => this.device.peek(song),
                    stunUrls: () => this.connection.stunUrls(),
                }),
        );

        try {
            await this.api.sharing.answer(offer.id, await (await this.server).accept(offer));
        } catch {
            // Late, or it left meanwhile
        }
    }

    private tell(delay = CALM) {
        clearTimeout(this.telling);

        if (this.events) {
            this.telling = setTimeout(() => {
                const songs = [...this.device.kept().values()]
                    .sort((one, other) => other.usedAt - one.usedAt)
                    .slice(0, MOST)
                    .map(({ id }) => id);

                // The next time that something changes, or that it connects again
                void this.api.sharing.setSongs(this.id, songs).catch(() => {});
            }, delay);
        }
    }

    private async report() {
        const { sums } = this;

        if (Object.values(sums).some((sum) => sum)) {
            this.sums = { ...NOTHING };

            await this.api.sharing.report(sums).catch(() => {
                Object.entries(sums).forEach(([key, sum]) => (this.sums[key as keyof SharingReport] += sum));
            });
        }
    }
}
