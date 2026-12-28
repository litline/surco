import { Component, computed, inject, input } from '@angular/core';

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
            (click)="mine.toggleFavorite(song())"
        >
            <ll-icon [fill]="on()">favorite</ll-icon>
        </button>
    `,
    styles: `
        .on {
            color: var(--ll-app);
        }
    `,
})
export class FavoriteButton {
    public readonly song = input.required<Song>();

    protected readonly mine = inject(MineStore);
    protected readonly on = computed(() => this.mine.isFavorite(this.song().id));
}
