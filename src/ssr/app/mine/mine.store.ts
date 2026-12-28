import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';

import { List, ListCreate, ListUpdate, Mine, Song } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { DownloadsStore } from '../device/downloads.store';
import { FAVORITES } from './favorites.const';

/** What this person has: favourites and lists. The device remembers it to show it without network */
@Injectable({ providedIn: 'root' })
export class MineStore {
    private readonly api = inject(CommonTokens.API);
    private readonly downloads = inject(DownloadsStore);
    private readonly feedback = inject(FeedbackService);
    private readonly session = inject(SessionStore);
    private readonly storage = inject(DOCUMENT).defaultView?.localStorage;
    private readonly first = onceRendered('MINE', () => this.api.mine.get());
    private readonly mine = signal<Mine | undefined>(undefined);
    private readonly liked = computed(() => new Set(this.mine()?.favorites));

    /** It could not be loaded, and there was nothing here */
    public readonly missing = computed(() => !this.mine());
    public readonly favorites = computed(() => this.liked().size);
    /** The last changed ones first */
    public readonly lists = computed(() => this.mine()?.lists ?? []);
    /** The ones where a song can be put */
    public readonly ownLists = computed(() => this.lists().filter(({ filter }) => !filter));

    public isFavorite(id: string) {
        return this.liked().has(id);
    }

    public find(id: string) {
        return this.lists().find((list) => list.id === id);
    }

    public async load() {
        if (this.session.state() !== 'ready') {
            return;
        }

        try {
            if (this.session.offline()) {
                throw new Error('There is no network');
            }

            this.show(await this.first());
        } catch {
            this.mine.update((mine) => mine ?? this.remembered());
        }
    }

    /** It is seen at once, and goes back when it can not be */
    public async toggleFavorite({ id }: Song) {
        const favorite = !this.isFavorite(id);
        const change = (on: boolean) =>
            this.mine.update((mine) => {
                const others = (mine?.favorites ?? []).filter((one) => one !== id);

                return { lists: [], ...mine, favorites: on ? [id, ...others] : others };
            });

        change(favorite);

        if (await this.attempt(() => this.api.mine.setFavorite(id, favorite))) {
            this.show(this.mine()!);
            void this.downloads.follow(FAVORITES);
        } else {
            change(!favorite);
        }
    }

    /** The new one, or nothing when it could not be */
    public async create(list: ListCreate, songs: Song[] = []): Promise<List | undefined> {
        let made: List | undefined;

        const done = await this.attempt(async () => {
            made = await this.api.mine.create(list);

            if (songs.length) {
                await this.api.mine.add(made.id, ids(songs));
            }
        });
        await this.refresh();

        return done ? made : undefined;
    }

    public async update(id: string, changes: ListUpdate) {
        const done = await this.attempt(() => this.api.mine.update(id, changes));

        if (done) {
            await this.changed(id);
        }

        return done;
    }

    public async delete(id: string) {
        const done = await this.attempt(() => this.api.mine.delete(id));

        if (done) {
            await this.changed(id);
        }

        return done;
    }

    /** How many were not there. Nothing when it could not be */
    public async add(id: string, songs: Song[]) {
        let added: number | undefined;

        await this.attempt(async () => {
            ({ added } = await this.api.mine.add(id, ids(songs)));
        });

        if (added) {
            await this.changed(id);
        }

        return added;
    }

    public async remove(id: string, song: string) {
        const done = await this.attempt(() => this.api.mine.remove(id, song));

        if (done) {
            await this.changed(id);
        }

        return done;
    }

    public async sort(id: string, songs: Song[]) {
        const done = await this.attempt(() => this.api.mine.sort(id, ids(songs)));

        if (done) {
            await this.changed(id);
        }

        return done;
    }

    private async changed(id: string) {
        await this.refresh();
        void this.downloads.follow(id);
    }

    private async refresh() {
        await this.api.mine.get().then(
            (mine) => this.show(mine),
            // What there was is almost right
            () => undefined,
        );
    }

    /** Nothing is written without network: another device may have changed it meanwhile */
    private attempt(work: () => Promise<unknown>) {
        if (this.session.offline()) {
            this.feedback.refuse('offline.missing');

            return Promise.resolve(false);
        }

        return this.feedback.attempt(work, (error) => {
            const { code } = error as { code?: string };

            return code === 'LIST_FULL' ? 'mine.full' : code === 'TOO_MANY_LISTS' ? 'mine.tooMany' : 'error';
        });
    }

    private show(mine: Mine) {
        this.mine.set(mine);

        try {
            this.storage?.setItem(this.key(), JSON.stringify(mine));
        } catch {
            // Without room, it is not seen without network
        }
    }

    private remembered(): Mine | undefined {
        try {
            return JSON.parse(this.storage?.getItem(this.key()) ?? '') as Mine;
        } catch {
            return undefined;
        }
    }

    /** The device erases it with everything else, when this person leaves */
    private key() {
        return `surco-mine-${this.session.me()?.id}`;
    }
}

const ids = (songs: Song[]) => songs.map(({ id }) => id);
