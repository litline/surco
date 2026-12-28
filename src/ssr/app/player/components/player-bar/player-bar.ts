import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlIconButton } from '@litline/design/button';
import { LlCover } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LL_PLAYER } from '@litline/design/player';

import { coverUrl } from '@common/functions/cover-url.function';
import { currentUrl } from '@common/functions/current-url.function';

import { FavoriteButton } from '../../../mine/components/favorite-button/favorite-button';

import { PlayerStore } from '../../player.store';
import { ModeButton } from '../mode-button/mode-button';

/** What is playing, under every screen */
@Component({
    selector: 'app-player-bar',
    imports: [
        ...LL_PLAYER,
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
    protected readonly artists = computed(() =>
        this.player
            .song()
            ?.artists.map(({ name }) => name)
            .join(', '),
    );

    private readonly url = currentUrl();
    protected readonly open = computed(() => this.url().split(/[?#]/)[0] === '/now');
}
