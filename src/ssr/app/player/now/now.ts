import { Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCover } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlGroove } from '@litline/design/groove';
import { LlIcon } from '@litline/design/icon';
import { LL_PLAYER } from '@litline/design/player';
import { LL_REORDER } from '@litline/design/reorder';
import { LL_TRACKS } from '@litline/design/tracks';

import { coverUrl } from '@common/functions/cover-url.function';

import { FavoriteButton } from '../../mine/components/favorite-button/favorite-button';

import { ModeButton } from '../components/mode-button/mode-button';
import { IQueued, PlayerStore } from '../player.store';

/** What plays, as a record that turns, and what comes later */
@Component({
    selector: 'app-now',
    imports: [
        ...LL_PLAYER,
        ...LL_REORDER,
        ...LL_TRACKS,
        FavoriteButton,
        LlButton,
        LlCover,
        LlGlyph,
        LlGroove,
        LlIcon,
        LlIconButton,
        ModeButton,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './now.html',
    styleUrl: './now.scss',
})
export class Now {
    protected readonly player = inject(PlayerStore);
    protected readonly coverUrl = coverUrl;

    protected stateOf({ key }: IQueued) {
        return this.player.current()?.key !== key ? null : this.player.playing() ? 'playing' : 'paused';
    }

    protected artistsOf({ song }: IQueued) {
        return song.artists.map(({ name }) => name).join(', ');
    }
}
