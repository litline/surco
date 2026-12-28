import { Component, computed, inject, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { Song } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../../../device/device.store';
import { PlayerStore } from '../../../player/player.store';

/** Plays all of it, in order or not */
@Component({
    selector: 'app-play-buttons',
    imports: [LlButton, LlIcon, LlIconButton, TranslocoPipe],
    template: `
        <button ll-button="filled" type="button" [disabled]="!some()" (click)="toggle()">
            <ll-icon fill>{{ playing() ? 'pause' : 'play_arrow' }}</ll-icon>
            {{ (playing() ? 'player.pause' : 'player.play') | transloco }}
        </button>
        <button
            ll-icon-button
            type="button"
            [disabled]="!some()"
            [attr.aria-label]="'player.playShuffled' | transloco"
            (click)="playShuffled()"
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
    /** How to have all of them, when these ones are only a part */
    public readonly whole = input<() => Promise<Song[]>>();

    protected readonly player = inject(PlayerStore);
    private readonly device = inject(DeviceStore);
    private readonly session = inject(SessionStore);
    private readonly inside = computed(() => this.songs().some(({ id }) => id === this.player.song()?.id));
    protected readonly playing = computed(() => this.inside() && this.player.playing());

    /** Without network, only what is here */
    protected readonly some = computed(() =>
        this.songs().some(({ id }) => !this.session.offline() || this.device.has(id)),
    );

    protected toggle() {
        if (this.inside()) {
            this.player.toggle();
        } else {
            this.player.play(this.songs());
            this.complete();
        }
    }

    protected playShuffled() {
        this.player.playShuffled(this.songs());
        this.complete();
    }

    private complete() {
        const whole = this.whole();

        if (whole) {
            void this.player.complete(whole);
        }
    }
}
