import { Component, computed, effect, inject, input, untracked } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlGlyph } from '@litline/design/glyph';

import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../../device.store';
import { DownloadsStore } from '../../downloads.store';
import { idOf, songsOf } from '../../functions/songs-of.function';
import { Downloadable } from '../../interfaces/device.interface';

/** Has something without network, or stops having it. It says how much of it has arrived */
@Component({
    selector: 'app-download-button',
    imports: [LlButton, LlGlyph, TranslocoPipe],
    template: `
        @if (shown()) {
            <button ll-button type="button" [attr.aria-pressed]="!!progress()" (click)="downloads.toggle(what())">
                <ll-glyph name="offline" [lit]="whole()" />
                @if (progress(); as progress) {
                    @if (whole()) {
                        {{ 'downloads.done' | transloco }}
                    } @else {
                        <span class="ll-tabular">{{ 'downloads.some' | transloco: progress }}</span>
                    }
                } @else {
                    {{ 'downloads.get' | transloco }}
                }
            </button>
        }
    `,
    styles: `
        :host {
            display: contents;
        }
    `,
})
export class DownloadButton {
    public readonly what = input.required<Downloadable>();

    private readonly device = inject(DeviceStore);
    private readonly session = inject(SessionStore);

    protected readonly downloads = inject(DownloadsStore);
    protected readonly progress = computed(() => this.downloads.progress(idOf(this.what())));
    protected readonly whole = computed(() => {
        const { done, total } = this.progress() ?? {};

        return !!total && done === total;
    });
    protected readonly shown = computed(() => this.device.ready() && (!!this.progress() || !this.session.offline()));

    constructor() {
        // The screen has it as it is now: another song, or one less
        effect(() => {
            const what = this.what();
            const kept = this.device.find(idOf(what));

            if (kept && !this.session.offline() && listOf(kept) !== listOf(what)) {
                untracked(() => void this.device.ask(what));
            }
        });
    }
}

const listOf = (what: Downloadable) =>
    songsOf(what)
        .map(({ id }) => id)
        .join();
