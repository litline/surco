import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';

import { IDraftWarning } from '../../functions/check-drafts.function';

export interface IPublishing {
    count: number;
    /** The ones that have something to look at */
    warned: { key: string; title: string; warnings: IDraftWarning[] }[];
    /** The ones that are not in the catalogue yet */
    artists: string[];
}

/** What is going to be published, before it is. Closes with which ones: all of them, or only the ones without warnings */
@Component({
    selector: 'app-publish-dialog',
    imports: [...LL_DIALOG, LlButton, TranslocoPipe],
    template: `
        <ll-dialog-header>
            <h2 llDialogTitle>{{ 'uploads.all.title' | transloco: { count: data.count } }}</h2>
        </ll-dialog-header>
        <ll-dialog-content class="content">
            <p class="ll-body-md">{{ 'uploads.all.text' | transloco }}</p>
            @if (data.artists.length) {
                <p class="ll-body-md">{{ 'uploads.all.artists' | transloco: { names: names } }}</p>
            }
            @if (data.warned.length) {
                <h3 class="ll-title-sm">{{ 'uploads.all.warned' | transloco: { count: data.warned.length } }}</h3>
                <ul>
                    @for (one of data.warned; track one.key) {
                        <li>
                            <span class="ll-body-md">{{ one.title || ('uploads.untitled' | transloco) }}</span>
                            @for (warning of one.warnings; track $index) {
                                <span class="ll-body-sm surco-muted">{{
                                    'editor.warnings.' + warning.code | transloco: { what: warning.what }
                                }}</span>
                            }
                        </li>
                    }
                </ul>
            }
        </ll-dialog-content>
        <ll-dialog-actions>
            <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
            @if (data.warned.length) {
                <button ll-button type="button" (click)="ref.close('all')">{{ 'uploads.all.anyway' | transloco }}</button>
                <button ll-button="filled" type="button" (click)="ref.close('clean')">
                    {{ (clean ? 'uploads.all.clean' : 'uploads.all.none') | transloco: { count: clean } }}
                </button>
            } @else {
                <button ll-button="filled" type="button" (click)="ref.close('all')">
                    {{ 'uploads.all.confirm' | transloco }}
                </button>
            }
        </ll-dialog-actions>
    `,
    styles: `
        .content {
            display: grid;
            gap: 12px;
        }

        p,
        h3,
        ul {
            margin: 0;
        }

        ul {
            display: grid;
            gap: 10px;
            padding: 0;
            list-style: none;
        }

        li {
            display: grid;
            overflow-wrap: anywhere;
        }
    `,
})
export class PublishDialog {
    protected readonly ref = inject<DialogRef<'all' | 'clean'>>(DialogRef);
    protected readonly data = inject<IPublishing>(LL_DIALOG_DATA);
    /** Between quotes: `Extremoduro y meth.` is only one */
    protected readonly names = this.data.artists.map((name) => `«${name}»`).join(', ');
    protected readonly clean = this.data.count - this.data.warned.length;
}
