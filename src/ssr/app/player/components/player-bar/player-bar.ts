import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlIconButton } from '@litline/design/button';
import { LlCover } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_PLAYER } from '@litline/design/player';
import { LL_SWIPE } from '@litline/design/swipe';

import { coverUrl } from '@common/functions/cover-url.function';
import { currentUrl } from '@common/functions/current-url.function';

import { FavoriteButton } from '../../../mine/components/favorite-button/favorite-button';

import { IQueued, PlayerStore } from '../../player.store';
import { ModeButton } from '../mode-button/mode-button';

/** What is playing, under every screen */
@Component({
    selector: 'app-player-bar',
    imports: [
        ...LL_PLAYER,
        ...LL_SWIPE,
        FavoriteButton,
        LlAlert,
        LlCover,
        LlGlyph,
        LlIcon,
        LlIconButton,
        ModeButton,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './player-bar.html',
    styles: `
        :host {
            position: relative;
            display: block;
            view-transition-name: app-player;
        }

        ll-alert {
            position: absolute;
            inset: auto 12px calc(100% + 12px);
            max-width: 520px;
            margin-inline: auto;
        }
    `,
})
export class PlayerBar {
    protected readonly player = inject(PlayerStore);
    protected readonly coverUrl = coverUrl;

    private readonly url = currentUrl();
    protected readonly open = computed(() => this.url().split(/[?#]/)[0] === '/now');
    protected readonly keyOf = ({ key }: IQueued) => key;

    protected artistsOf({ song }: IQueued) {
        return song.artists.map(({ name }) => name).join(', ');
    }
}
