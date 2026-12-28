import { Component, computed, inject, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { Song } from '@package';

import { PlayerStore } from '../../../player/player.store';

/** Plays all of it, in order or not */
@Component({
    selector: 'app-play-buttons',
    imports: [LlButton, LlIcon, LlIconButton, TranslocoPipe],
    template: `
        <button ll-button="filled" type="button" [disabled]="!songs().length" (click)="toggle()">
            <ll-icon fill>{{ playing() ? 'pause' : 'play_arrow' }}</ll-icon>
            {{ (playing() ? 'player.pause' : 'player.play') | transloco }}
        </button>
        <button
            ll-icon-button
            type="button"
            [disabled]="!songs().length"
            [attr.aria-label]="'player.playShuffled' | transloco"
            (click)="player.playShuffled(songs())"
        >
            <ll-icon>shuffle</ll-icon>
        </button>
        <ng-content />
    `,
    styles: `
        :host {
            display: flex;
            flex-wrap: wrap;
            align-items: center;
            gap: 10px;
        }
    `,
})
export class PlayButtons {
    public readonly songs = input.required<Song[]>();

    protected readonly player = inject(PlayerStore);
    private readonly inside = computed(() => this.songs().some(({ id }) => id === this.player.song()?.id));
    protected readonly playing = computed(() => this.inside() && this.player.playing());

    protected toggle() {
        if (this.inside()) {
            this.player.toggle();
        } else {
            this.player.play(this.songs());
        }
    }
}
