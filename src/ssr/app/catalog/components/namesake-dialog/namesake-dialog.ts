import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { labelOf } from '../../../../../music/label-of.function';
import { CatalogStore } from '../../stores/catalog.store';

/** One more artist with a name that others have. Closes with what tells it apart, which can not be of another one */
@Component({
    selector: 'app-namesake-dialog',
    imports: [...LL_DIALOG, ...LL_FORM_FIELD_DIRECTIVES, LlButton, LlInput, TranslocoPipe],
    template: `
        <form (submit)="$event.preventDefault(); !taken() && ref.close(clean())">
            <ll-dialog-header>
                <h2 llDialogTitle>{{ 'who.other' | transloco: { name: data.name } }}</h2>
            </ll-dialog-header>
            <ll-dialog-content>
                <ll-form-field>
                    <ll-label>{{ 'who.detail' | transloco }}</ll-label>
                    <input
                        #field
                        llInput
                        required
                        maxlength="60"
                        autocomplete="off"
                        [value]="detail()"
                        (focus)="field.select()"
                        (input)="detail.set(field.value)"
                    />
                    <ll-hint>{{
                        taken() ? ('who.taken' | transloco: { name: label() }) : ('who.detailHint' | transloco: { name: label() })
                    }}</ll-hint>
                </ll-form-field>
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button ll-button="filled" type="submit" [disabled]="!clean() || taken()">
                    {{ 'who.create' | transloco }}
                </button>
            </ll-dialog-actions>
        </form>
    `,
})
export class NamesakeDialog {
    protected readonly ref = inject<DialogRef<string>>(DialogRef);
    protected readonly data = inject<{ name: string }>(LL_DIALOG_DATA);
    private readonly people = inject(CatalogStore).people;

    protected readonly detail = signal(this.people().nextDetail(this.data.name));
    /** The songs write their artists with `;` between them */
    protected readonly clean = computed(() => this.detail().replace(/;/g, ',').replace(/\s+/g, ' ').trim());
    protected readonly label = computed(() => labelOf({ name: this.data.name, detail: this.clean() }));
    protected readonly taken = computed(() => !!this.clean() && this.people().has(this.label()));
}
