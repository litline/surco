import { Component, inject, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlCover } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlGroove } from '@litline/design/groove';
import { LlIcon } from '@litline/design/icon';
import { LL_PLAYER } from '@litline/design/player';
import { LL_REORDER } from '@litline/design/reorder';
import { LL_SWIPE } from '@litline/design/swipe';
import { LL_TRACKS } from '@litline/design/tracks';

import { coverUrl } from '@common/functions/cover-url.function';

import { FavoriteButton } from '../../mine/components/favorite-button/favorite-button';

import { ModeButton } from '../components/mode-button/mode-button';
import { IQueued, PlayerStore } from '../player.store';

interface IPlace {
    key?: number;
    time: number;
}

/** What plays, as a record that turns, and what comes later */
@Component({
    selector: 'app-now',
    imports: [
        ...LL_PLAYER,
        ...LL_REORDER,
        ...LL_SWIPE,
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
    protected readonly keyOf = ({ key }: IQueued) => key;
    /** Where the one of before was when it stopped: its record leaves as it was */
    private readonly left = linkedSignal<IPlace, IPlace & { last?: IPlace }>({
        source: () => ({ key: this.player.current()?.key, time: this.player.time() }),
        computation: (now, before) => ({
            ...now,
            last: before && before.value.key !== now.key ? before.source : before?.value.last,
        }),
    });

    protected leftAt({ key }: IQueued) {
        const { last } = this.left();

        return last?.key === key ? last.time : 0;
    }

    protected stateOf({ key }: IQueued) {
        return this.player.current()?.key !== key ? null : this.player.playing() ? 'playing' : 'paused';
    }

    protected artistsOf({ song }: IQueued) {
        return song.artists.map(({ name }) => name).join(', ');
    }
}
