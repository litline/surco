import { Component, computed, inject, input } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlBadge } from '@litline/design/badge';

import { UploadsStore } from '../../stores/uploads.store';

/** How a file goes on its way to Vitral, by its key or by its id. Nothing when it did not leave from this page */
@Component({
    selector: 'app-upload-state',
    imports: [LlBadge, TranslocoPipe],
    template: `
        @if (view(); as view) {
            @switch (view.status) {
                @case ('done') {
                    <ll-badge color="success">{{ 'uploads.states.done' | transloco }}</ll-badge>
                }
                @case ('failed') {
                    <ll-badge color="error" [title]="'uploads.failures.' + view.failure | transloco">{{
                        'uploads.states.failed' | transloco
                    }}</ll-badge>
                }
                @case ('waiting') {
                    <span class="ll-body-sm surco-muted">{{ 'uploads.states.waiting' | transloco }}</span>
                }
                @default {
                    <span class="ll-body-sm ll-tabular">{{ view.percent }} %</span>
                }
            }
        } @else {
            <ng-content />
        }
    `,
})
export class UploadState {
    public readonly file = input.required<string>();

    private readonly uploads = inject(UploadsStore);

    protected readonly view = computed(() => this.uploads.views().get(this.file()));
}
