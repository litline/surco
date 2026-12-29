import { computed, inject, Injectable, Signal, signal } from '@angular/core';

import { SongFilter, SongOrder } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';
import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../device/device.store';
import { DownloadableKind } from '../device/interfaces/device.interface';
import { askList } from '../mine/ask-list.function';

type Problem = 'error' | 'missing';

export interface ILoaded<T, A extends unknown[]> {
    data: Signal<T | undefined>;
    /** Why there is nothing on the screen */
    problem: Signal<Problem | undefined>;
    load(...args: A): Promise<void>;
}

/** What a screen shows: what arrived, or why it did not. It has to be called where `inject` works */
function loaded<T extends object, A extends unknown[] = []>(
    name: string,
    ask: (...args: A) => Promise<T>,
): ILoaded<T, A> {
    const value = signal<Problem | T | undefined>(undefined);
    const first = onceRendered<Problem | T, A>(name, (...args) =>
        ask(...args).catch((error: { status?: number }) => (error.status === 404 ? 'missing' : 'error')),
    );

    let asked = 0;

    return {
        data: computed(() => {
            const now = value();

            return typeof now === 'string' ? undefined : (now as T | undefined);
        }),
        problem: computed(() => {
            const now = value();

            return typeof now === 'string' ? (now as Problem) : undefined;
        }),
        load: async (...args) => {
            const turn = ++asked;
            const found = await first(...args);

            // Somebody asked for something else meanwhile, and this one arrived later
            if (turn === asked) {
                value.set(found);
            }
        },
    };
}

/** Songs that are asked for at once, to choose among them */
export const SONGS_PAGE = 50;

/** What is published, as each screen asks for it */
@Injectable({ providedIn: 'root' })
export class MusicStore {
    private readonly api = inject(CommonTokens.API);
    private readonly device = inject(DeviceStore);
    private readonly session = inject(SessionStore);

    /** The same as its screens, for whoever does not have one */
    public readonly ask = {
        album: (id: string) => this.orKept('album', id, () => this.api.albums.get(id)),
        view: (id: string) => this.orKept('view', id, () => this.api.songs.view(id)),
        list: (id: string) => this.orKept('list', id, () => askList(this.api, id)),
    };

    public readonly home = loaded('HOME', () => this.api.home());
    public readonly explore = loaded('EXPLORE', () => this.api.explore());
    public readonly albums = loaded('ALBUMS', () => this.api.albums.list());
    public readonly album = loaded('ALBUM', this.ask.album);
    public readonly artists = loaded('ARTISTS', () => this.api.artists.list());
    public readonly artist = loaded('ARTIST', (id: string) => this.api.artists.get(id));
    public readonly view = loaded('VIEW', this.ask.view);
    public readonly list = loaded('LIST', this.ask.list);
    /** Without the artists: there can be thousands, and only some are seen */
    public readonly filters = loaded('FILTERS', () => this.api.songs.filters(false));
    /** The artists of a filter, to say how they are called */
    public readonly chosen = loaded('CHOSEN', async (ids: string[]) => (ids.length ? this.api.songs.artists({ ids }) : []));
    /** The ones that have what is written */
    public readonly suggested = loaded('SUGGESTED', (q: string) => this.api.songs.artists({ q }));
    /** The first ones */
    public readonly songs = loaded('SONGS', (filter: SongFilter, order?: SongOrder) =>
        this.api.songs.list(filter, order, { limit: SONGS_PAGE }),
    );
    public readonly found = loaded('FOUND', async (text: string) =>
        text ? this.api.search(text) : { artists: [], albums: [], songs: [] },
    );

    /** Without network, what was asked to keep is seen as it was */
    private async orKept<T>(kind: DownloadableKind, id: string, ask: () => Promise<T>): Promise<T> {
        const kept = this.device.find(`${kind}:${id}`)?.detail as T | undefined;

        if (kept && this.session.offline()) {
            return kept;
        }

        try {
            return await ask();
        } catch (error) {
            const { status = 500 } = error as { status?: number };

            if (kept && status >= 500) {
                return kept;
            }

            throw error;
        }
    }
}
