import { computed, inject, Injectable, Signal, signal } from '@angular/core';

import { SongFilter, SongOrder } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';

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

    return {
        data: computed(() => {
            const now = value();

            return typeof now === 'string' ? undefined : (now as T | undefined);
        }),
        problem: computed(() => {
            const now = value();

            return typeof now === 'string' ? (now as Problem) : undefined;
        }),
        load: async (...args) => value.set(await first(...args)),
    };
}

/** What is published, as each screen asks for it */
@Injectable({ providedIn: 'root' })
export class MusicStore {
    private readonly api = inject(CommonTokens.API);

    public readonly home = loaded('HOME', () => this.api.home());
    public readonly albums = loaded('ALBUMS', () => this.api.albums.list());
    public readonly album = loaded('ALBUM', (id: string) => this.api.albums.get(id));
    public readonly artists = loaded('ARTISTS', () => this.api.artists.list());
    public readonly artist = loaded('ARTIST', (id: string) => this.api.artists.get(id));
    public readonly view = loaded('VIEW', (id: string) => this.api.songs.view(id));
    public readonly filters = loaded('FILTERS', () => this.api.songs.filters());
    public readonly songs = loaded('SONGS', (filter: SongFilter, order?: SongOrder) =>
        this.api.songs.list(filter, order),
    );
    public readonly found = loaded('FOUND', async (text: string) =>
        text ? this.api.search(text) : { artists: [], albums: [], songs: [] },
    );
}
