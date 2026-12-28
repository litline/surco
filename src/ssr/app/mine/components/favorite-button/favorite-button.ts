import { Component, computed, inject, input, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { Song } from '@package';

import { MineStore } from '../../mine.store';

@Component({
    selector: 'app-favorite-button',
    imports: [LlIcon, LlIconButton, TranslocoPipe],
    template: `
        <button
            ll-icon-button="text"
            type="button"
            [class.on]="on()"
            [attr.aria-label]="'mine.favorite' | transloco"
            [attr.aria-pressed]="on()"
            [class.liked]="liked()"
            (click)="press()"
        >
            <ll-icon [fill]="on()">favorite</ll-icon>
        </button>
    `,
    styles: `
        .on {
            color: var(--ll-app);
        }

        .liked ll-icon {
            animation: liked 420ms cubic-bezier(0.22, 1, 0.36, 1);
        }

        @keyframes liked {
            30% {
                scale: 1.35;
            }
        }

        @media (prefers-reduced-motion: reduce) {
            .liked ll-icon {
                animation: none;
            }
        }
    `,
})
export class FavoriteButton {
    public readonly song = input.required<Song>();

    protected readonly mine = inject(MineStore);
    protected readonly on = computed(() => this.mine.isFavorite(this.song().id));
    /** Only for whoever has just pressed it, and not each time that a favourite is seen */
    protected readonly liked = signal(false);

    protected press() {
        this.liked.set(!this.on());
        void this.mine.toggleFavorite(this.song());
    }
}
