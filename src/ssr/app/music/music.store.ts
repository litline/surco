import { inject, Injectable, signal } from '@angular/core';

import { Album, AlbumDetail } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { onceRendered } from '@common/functions/once-rendered.function';

type Loaded<T> = T | 'error' | 'missing' | undefined;

const toProblem = (error: unknown) => ((error as { status?: number }).status === 404 ? 'missing' : 'error');

/** What is published */
@Injectable({ providedIn: 'root' })
export class MusicStore {
    private readonly api = inject(CommonTokens.API);
    private readonly all = signal<Loaded<Album[]>>(undefined);
    private readonly one = signal<Loaded<AlbumDetail>>(undefined);
    private readonly first = onceRendered('ALBUMS', () => this.api.albums.list().catch(toProblem));
    private readonly firstOne = onceRendered('ALBUM', (id: string) => this.api.albums.get(id).catch(toProblem));

    public readonly albums = this.all.asReadonly();
    public readonly album = this.one.asReadonly();

    public async loadAlbums() {
        this.all.set(await this.first());
    }

    public async loadAlbum(id: string) {
        this.one.set(await this.firstOne(id));
    }
}
