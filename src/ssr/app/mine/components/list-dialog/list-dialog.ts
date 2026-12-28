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

import { List, SongFilter, SongOrder } from '@package';

import { ORDERS } from '../../../music/orders.const';
import { MineStore } from '../../mine.store';

export interface IListDialogData {
    /** The one that changes. Without it, a new one */
    list?: List;
    /** A new one that fills by itself */
    filter?: SongFilter;
    order?: SongOrder;
}

/** What a list is called and, if it fills by itself, how its songs are ordered. Closes with its id */
@Component({
    selector: 'app-list-dialog',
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
                <h2 llDialogTitle>
                    {{ (data.list ? 'mine.edit' : smart ? 'mine.newSmart' : 'mine.new') | transloco }}
                </h2>
            </ll-dialog-header>
            <ll-dialog-content>
                <ll-form-field>
                    <ll-label>{{ 'mine.name' | transloco }}</ll-label>
                    <input llInput name="name" required maxlength="100" pattern=".*\\S.*" [(ngModel)]="name" />
                </ll-form-field>
                @if (smart) {
                    <ll-form-field>
                        <ll-label>{{ 'explore.order' | transloco }}</ll-label>
                        <ll-select name="order" [(ngModel)]="order">
                            @for (one of orders; track one) {
                                <ll-option [value]="one">{{ 'explore.orders.' + one | transloco }}</ll-option>
                            }
                        </ll-select>
                    </ll-form-field>
                }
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
export class ListDialog {
    protected readonly ref = inject<DialogRef<string>>(DialogRef);
    protected readonly data = inject<IListDialogData>(LL_DIALOG_DATA);
    private readonly mine = inject(MineStore);

    protected readonly smart = !!(this.data.filter ?? this.data.list?.filter);
    protected readonly orders = ORDERS;
    protected readonly working = signal(false);
    protected readonly name = signal(this.data.list?.name ?? '');
    protected readonly order = signal<SongOrder>(this.data.list?.order ?? this.data.order ?? 'published');

    protected async save() {
        const { list, filter } = this.data;
        const written = { name: this.name(), ...(this.smart && { order: this.order() }) };

        this.working.set(true);
        const id = list
            ? (await this.mine.update(list.id, written)) && list.id
            : (await this.mine.create({ ...written, filter }))?.id;
        this.working.set(false);

        if (id) {
            this.ref.close(id);
        }
    }
}
