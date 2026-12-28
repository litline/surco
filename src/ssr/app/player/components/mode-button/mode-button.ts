import { Component, computed, inject, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { PlayerStore } from '../../player.store';

/** Any order, or again and again */
@Component({
    selector: 'app-mode-button',
    imports: [LlIcon, LlIconButton, TranslocoPipe],
    template: `
        <button
            ll-icon-button="text"
            type="button"
            [class.on]="on()"
            [attr.aria-label]="label() | transloco"
            [attr.aria-pressed]="on()"
            (click)="press()"
        >
            <ll-icon>{{ icon() }}</ll-icon>
        </button>
    `,
    styles: `
        .on {
            color: var(--ll-app);
        }
    `,
})
export class ModeButton {
    public readonly mode = input.required<'repeat' | 'shuffle'>();

    private readonly player = inject(PlayerStore);
    private readonly shuffles = computed(() => this.mode() === 'shuffle');
    protected readonly on = computed(() =>
        this.shuffles() ? this.player.shuffle() : this.player.repeat() !== 'off',
    );
    protected readonly label = computed(() =>
        this.shuffles() ? 'player.shuffle' : `player.repeats.${this.player.repeat()}`,
    );
    protected readonly icon = computed(() =>
        this.shuffles() ? 'shuffle' : this.player.repeat() === 'one' ? 'repeat_one' : 'repeat',
    );

    protected press() {
        if (this.shuffles()) {
            this.player.toggleShuffle();
        } else {
            this.player.toggleRepeat();
        }
    }
}
