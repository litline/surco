import { DOCUMENT } from '@angular/common';
import { computed, effect, inject, Injectable, signal, untracked } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { Song } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { askList } from '../mine/ask-list.function';
import { FAVORITES } from '../mine/favorites.const';
import { isHabit } from '../mine/habits.const';
import { Phone } from '../native/phone.service';
import { LoaderService } from '../player/loader.service';

import { DeviceStore } from './device.store';
import { idOf, songsOf } from './functions/songs-of.function';
import { Downloadable, ICollection } from './interfaces/device.interface';

/** Songs that are brought at once. The second one, so that the connections do not wait at the end of the first */
const TOGETHER = 2;
/** The most that Surco answers about at once */
const MOST = 1000;
/** ms until a record, or a view, is compared again with what there is now */
const OLD = 6 * 60 * 60_000;
/** ms until somebody that has not closed the page is asked for again */
const CHECK = 30 * 60_000;

export interface IProgress {
    done: number;
    total: number;
}

/** Brings what was asked to have without network, and takes away what can not be listened to anymore */
@Injectable({ providedIn: 'root' })
export class DownloadsStore {
    private readonly api = inject(CommonTokens.API);
    private readonly device = inject(DeviceStore);
    private readonly feedback = inject(FeedbackService);
    private readonly loader = inject(LoaderService);
    private readonly session = inject(SessionStore);
    private readonly document = inject(DOCUMENT);
    private readonly phone = inject(Phone);
    private readonly words = inject(TranslocoService);

    private started = false;
    private checkedAt = 0;
    private checking?: Promise<void>;

    /** Only one of the tabs brings them */
    private readonly mine = signal(false);
    private readonly gone = signal<ReadonlySet<string>>(new Set());

    private readonly inside = computed(() => this.session.state() === 'ready' && !this.session.offline());
    /** What has not arrived yet, in order */
    public readonly pending = computed(() =>
        [...this.device.wanted().keys()].filter((id) => !this.device.has(id) && !this.gone().has(id)),
    );
    /** The ones that are arriving now */
    private readonly next = computed(
        () => (this.mine() && this.inside() && !this.device.full() ? this.pending().slice(0, TOGETHER) : []),
        { equal: (one, other) => one.join() === other.join() },
    );

    constructor() {
        effect(() => {
            const ids = this.next();

            if (this.started) {
                untracked(() => this.loader.bring(ids));
            }
        });
        // With the app of Android, they go on when it is not seen
        effect(() => {
            const { size: total } = this.device.wanted();
            const done = total - this.pending().length;
            const notice = this.next().length
                ? {
                      title: this.words.translate('downloads.going'),
                      text: this.words.translate('downloads.some', { done, total }),
                      percent: Math.floor((done / total) * 100),
                  }
                : undefined;

            untracked(() => this.phone.keep(notice));
        });
        // It is not published anymore, or this person can not listen anymore
        effect(() => {
            const { id, error } = this.loader.refused() ?? {};
            const { status } = (error ?? {}) as { status?: number };

            untracked(() => {
                if (status === 401 || status === 403) {
                    void this.session.refresh();
                } else if (id && this.device.wanted().has(id)) {
                    this.gone.update((gone) => new Set(gone).add(id));
                    void this.check();
                }
            });
        });
        // At the beginning, and each time that the network comes back
        effect(() => {
            if (this.inside() && this.device.ready()) {
                untracked(() => void this.check());
            }
        });
    }

    /** In the browser, once it is known who listens */
    public start() {
        if (this.started) {
            return;
        }

        this.started = true;
        const { locks } = this.document.defaultView!.navigator as { locks?: LockManager };

        if (locks) {
            // It is of this tab until it is closed. Then, of another one
            void locks.request('surco-downloads', () => {
                this.mine.set(true);

                return new Promise(() => {});
            });
        } else {
            this.mine.set(true);
        }

        this.document.addEventListener('visibilitychange', () => {
            if (!this.document.hidden && this.inside() && Date.now() - this.checkedAt > CHECK) {
                void this.session.refresh().then(() => this.check());
            }
        });
    }

    /** Undefined when nobody asked for it */
    public progress(id: string): IProgress | undefined {
        const one = this.device.find(id);

        return one && this.progressOf(one);
    }

    public progressOf(one: ICollection): IProgress {
        const songs = songsOf(one);

        return { done: songs.filter(({ id }) => this.device.has(id)).length, total: songs.length };
    }

    public nameOf({ kind, detail }: Downloadable) {
        if (kind === 'list' && isHabit(detail.id)) {
            return this.words.translate<string>(`mine.habits.${detail.id}`);
        }

        return kind === 'list' && detail.id === FAVORITES
            ? this.words.translate<string>('mine.favorites')
            : kind === 'album' || kind === 'song'
              ? detail.title
              : detail.name;
    }

    /** Keeps it, or stops keeping it */
    public async toggle(what: Downloadable) {
        const id = idOf(what);

        if (this.device.find(id)) {
            await this.leave(id);
            return;
        }

        // Whoever asks for it has just pressed something: it is when a browser listens. It may erase it by itself if not
        void this.document.defaultView?.navigator.storage?.persist?.().catch(() => false);
        this.gone.set(new Set());
        await this.device.ask(what);
    }

    public async leave(id: string) {
        const one = this.device.find(id);
        const name = this.nameOf(one!);

        // One song comes back in a moment
        if (one!.kind === 'song' || (await this.feedback.confirm('downloads.leave', { name }, null))) {
            await this.device.leave(id);
        }
    }

    /** This person has just changed a list. If it is here, it has to have the same songs */
    public async follow(id: string) {
        const one = this.device.find(`list:${id}`);

        if (one) {
            // It will be done the next time
            await this.renew(one).catch(() => {});
        }
    }

    /** What there is here, against what is published now */
    public check() {
        return (this.checking ??= this.compare()
            // It will be done the next time
            .catch(({ status }: { status?: number }) => {
                if (status === 401 || status === 403) {
                    void this.session.refresh();
                }
            })
            .finally(() => (this.checking = undefined)));
    }

    private async compare() {
        const ids = [...new Set([...this.device.wanted().keys(), ...this.device.kept().keys()])];
        const published: Song[] = [];

        this.checkedAt = Date.now();

        for (let from = 0; from < ids.length; from += MOST) {
            published.push(...(await this.api.songs.available(ids.slice(from, from + MOST))));
        }

        if (ids.length) {
            await this.device.update(ids, published);
        }

        // They may have more songs, or fewer
        for (const one of this.device.collections()) {
            if (one.kind !== 'song' && Date.now() - one.checkedAt > OLD) {
                await this.renew(one);
            }
        }
    }

    private async renew({ id, kind, detail }: ICollection) {
        try {
            await this.device.ask(
                kind === 'album'
                    ? { kind, detail: await this.api.albums.get(detail.id) }
                    : kind === 'list'
                      ? { kind, detail: await askList(this.api, detail.id) }
                      : { kind: 'view', detail: await this.api.songs.view(detail.id) },
            );
        } catch (error) {
            if ((error as { status?: number }).status !== 404) {
                throw error;
            }

            await this.device.leave(id);
        }
    }
}
