import { DialogRef } from '@angular/cdk/dialog';
import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlGlyph } from '@litline/design/glyph';
import { LlInput } from '@litline/design/input';
import { LL_LIST } from '@litline/design/list';

import { Song } from '@package';

import { FeedbackService } from '@common/services/feedback.service';

import { MineStore } from '../../mine.store';

/** In which list these songs go: one that there is already, or a new one */
@Component({
    selector: 'app-add-to-list',
    imports: [
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        ...LL_LIST,
        FormsModule,
        LlButton,
        LlGlyph,
        LlInput,
        TranslocoPipe,
    ],
    template: `
        <form #form="ngForm" (ngSubmit)="create()">
            <ll-dialog-header>
                <h2 llDialogTitle>{{ 'mine.add' | transloco }}</h2>
            </ll-dialog-header>
            <ll-dialog-content>
                @if (mine.ownLists().length) {
                    <ll-nav-list [attr.aria-label]="'mine.lists' | transloco">
                        @for (list of mine.ownLists(); track list.id) {
                            <button ll-list-item type="button" [disabled]="working()" (click)="add(list.id, list.name)">
                                <ll-glyph llListItemIcon name="playlist" />
                                <span llListItemTitle>{{ list.name }}</span>
                                <span llListItemMeta class="ll-tabular">{{ list.tracks }}</span>
                            </button>
                        }
                    </ll-nav-list>
                }
                <ll-form-field>
                    <ll-label>{{ 'mine.new' | transloco }}</ll-label>
                    <input llInput name="name" required maxlength="100" pattern=".*\\S.*" [(ngModel)]="name" />
                </ll-form-field>
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button ll-button="filled" type="submit" [disabled]="form.invalid || working()">
                    {{ 'mine.create' | transloco }}
                </button>
            </ll-dialog-actions>
        </form>
    `,
})
export class AddToList {
    protected readonly ref = inject<DialogRef<void>>(DialogRef);
    protected readonly mine = inject(MineStore);
    private readonly songs = inject<Song[]>(LL_DIALOG_DATA);
    private readonly feedback = inject(FeedbackService);
    private readonly router = inject(Router);

    protected readonly name = signal('');
    protected readonly working = signal(false);

    protected async add(id: string, name: string) {
        this.working.set(true);
        const added = await this.mine.add(id, this.songs);
        this.working.set(false);

        if (added !== undefined) {
            this.done(added ? 'mine.added' : 'mine.there', id, name);
        }
    }

    protected async create() {
        this.working.set(true);
        const list = await this.mine.create({ name: this.name() }, this.songs);
        this.working.set(false);

        if (list) {
            this.done('mine.added', list.id, list.name);
        }
    }

    private done(key: string, id: string, name: string) {
        this.ref.close();
        this.feedback.done(key, { name }, () => void this.router.navigate(['/mine', id]), 'mine.see');
    }
}
