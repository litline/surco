import { afterNextRender, Component, computed, DestroyRef, ElementRef, inject, input, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlCoverTile } from '@litline/design/cover';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';
import { LlShelf } from '@litline/design/shelf';

import { coverUrl } from '@common/functions/cover-url.function';

import { AlbumShelf } from '../components/album-shelf/album-shelf';
import { Nothing } from '../components/nothing/nothing';
import { SongList } from '../components/song-list/song-list';
import { MusicStore } from '../music.store';

/** ms without writing */
const DELAY = 250;

/** Artists, records and songs by their name. What is looked for is in the address */
@Component({
    selector: 'app-search',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        AlbumShelf,
        LlCoverTile,
        LlIcon,
        LlInput,
        LlShelf,
        Nothing,
        RouterLink,
        SongList,
        TranslocoPipe,
    ],
    templateUrl: './search.html',
    styleUrl: './search.scss',
})
export class Search {
    public readonly q = input('');

    private readonly music = inject(MusicStore);
    private readonly router = inject(Router);
    private readonly field = viewChild.required<ElementRef<HTMLInputElement>>('field');
    private waiting?: ReturnType<typeof setTimeout>;

    protected readonly coverUrl = coverUrl;
    protected readonly found = this.music.found.data;
    protected readonly problem = this.music.found.problem;
    protected readonly nothing = computed(() => {
        const { artists = [], albums = [], songs = [] } = this.found() ?? {};

        return !artists.length && !albums.length && !songs.length;
    });

    constructor() {
        afterNextRender(() => !this.q() && this.field().nativeElement.focus());
        inject(DestroyRef).onDestroy(() => clearTimeout(this.waiting));
    }

    protected write(text: string) {
        clearTimeout(this.waiting);
        // Each letter is not another screen to go back to
        this.waiting = setTimeout(
            () => void this.router.navigate(['/search'], { queryParams: { q: text.trim() || null }, replaceUrl: true }),
            DELAY,
        );
    }
}
