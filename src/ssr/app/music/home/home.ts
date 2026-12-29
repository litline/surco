import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlCoverTile } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LlShelf } from '@litline/design/shelf';

import { coverUrl } from '@common/functions/cover-url.function';
import { SessionStore } from '@common/stores/session.store';

import { AlbumShelf } from '../components/album-shelf/album-shelf';
import { HabitShelf } from '../components/habit-shelf/habit-shelf';
import { Nothing } from '../components/nothing/nothing';
import { MusicStore } from '../music.store';

/** The first screen: what the curators have chosen, what this person was listening to, and what is new */
@Component({
    selector: 'app-home',
    imports: [
        AlbumShelf,
        HabitShelf,
        LlButton,
        LlCoverTile,
        LlGlyph,
        LlIcon,
        LlShelf,
        Nothing,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './home.html',
    styleUrl: './home.scss',
})
export class Home {
    private readonly music = inject(MusicStore);

    protected readonly coverUrl = coverUrl;
    protected readonly session = inject(SessionStore);
    protected readonly problem = this.music.home.problem;
    protected readonly home = this.music.home.data;
    protected readonly empty = computed(() => !this.home()?.latest.length);
}
