import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlOption } from '@litline/design/core';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlSelect } from '@litline/design/select';

import { CatalogView, SongFilter, SongOrder } from '@package';

import { FeedbackService } from '@common/services/feedback.service';

import { ORDERS, RANKINGS } from '../../../music/orders.const';
import { ViewsStore } from '../../stores/views.store';

const LIMITS = [0, 25, 50, 100];
/** Of what is the most of something, the end does not matter */
const USUAL = 50;

export interface IViewDialogData {
    /** The one that changes. Without it, a new one */
    view?: CatalogView;
    /** Which songs has a new one */
    filter?: SongFilter;
    order?: SongOrder;
}

/** What a row of the first screen is called, and how its songs are ordered. Closes with `true` once it is saved */
@Component({
    selector: 'app-view-dialog',
    imports: [
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        FormsModule,
        LlButton,
        LlInput,
        LlOption,
        LlSelect,
        TranslocoPipe,
    ],
    template: `
        <form #form="ngForm" (ngSubmit)="save()">
            <ll-dialog-header>
                <h2 llDialogTitle>{{ (data.view ? 'views.change' : 'views.new') | transloco }}</h2>
            </ll-dialog-header>
            <ll-dialog-content>
                <ll-form-field>
                    <ll-label>{{ 'views.name' | transloco }}</ll-label>
                    <input llInput name="name" required maxlength="100" pattern=".*\\S.*" [(ngModel)]="name" />
                </ll-form-field>
                <ll-form-field>
                    <ll-label>{{ 'views.text' | transloco }}</ll-label>
                    <input llInput name="text" maxlength="500" [(ngModel)]="text" />
                </ll-form-field>
                <ll-form-field>
                    <ll-label>{{ 'explore.order' | transloco }}</ll-label>
                    <ll-select name="order" [(ngModel)]="order">
                        @for (one of orders; track one) {
                            <ll-option [value]="one">{{ 'explore.orders.' + one | transloco }}</ll-option>
                        }
                    </ll-select>
                </ll-form-field>
                <ll-form-field>
                    <ll-label>{{ 'views.limit' | transloco }}</ll-label>
                    <ll-select name="limit" [(ngModel)]="limit">
                        @for (one of limits; track one) {
                            <ll-option [value]="one">
                                {{ (one ? 'views.first' : 'views.everything') | transloco: { count: one } }}
                            </ll-option>
                        }
                    </ll-select>
                </ll-form-field>
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button ll-button="filled" type="submit" [loading]="working()" [disabled]="form.invalid">
                    {{ 'save' | transloco }}
                </button>
            </ll-dialog-actions>
        </form>
    `,
})
export class ViewDialog {
    protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
    protected readonly data = inject<IViewDialogData>(LL_DIALOG_DATA);
    private readonly feedback = inject(FeedbackService);
    private readonly views = inject(ViewsStore);

    protected readonly orders = ORDERS;
    protected readonly working = signal(false);
    protected readonly name = signal(this.data.view?.name ?? '');
    protected readonly text = signal(this.data.view?.text ?? '');
    protected readonly order = signal<SongOrder>(this.data.view?.order ?? this.data.order ?? 'published');

    protected readonly limit = signal(this.data.view ? (this.data.view.limit ?? 0) : isMost(this.order()) ? USUAL : 0);
    /** Also the one that it has, if it was not chosen here */
    protected readonly limits = [...new Set([...LIMITS, this.limit()])].sort((one, other) => one - other);

    protected async save() {
        const { view, filter = {} } = this.data;
        const written = { name: this.name(), text: this.text(), order: this.order(), limit: this.limit() };

        this.working.set(true);
        const saved = await this.feedback.attempt(
            () => (view ? this.views.update(view.id, written) : this.views.create({ ...written, filter })),
            (error) => ((error as { code?: string }).code === 'VIEW_EXISTS' ? 'views.exists' : 'error'),
        );
        this.working.set(false);

        if (saved) {
            this.ref.close(true);
        }
    }
}

function isMost(order: SongOrder) {
    return order === 'plays' || RANKINGS.includes(order);
}
