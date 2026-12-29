import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { ArtistNames, ArtistRef } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { FeedbackService } from '@common/services/feedback.service';

import { keyOf } from '../../../../../music/key-of.function';
import { labelOf } from '../../../../../music/label-of.function';
import { CatalogStore } from '../../stores/catalog.store';
import { WordPicker } from '../word-picker/word-picker';

const ERRORS: Record<string, string> = {
    NAME_IN_USE: 'artists.nameInUse',
    ARTIST_EXISTS: 'artists.exists',
    ARTIST_UNSURE: 'artists.unsure',
    DETAIL_IN_USE: 'artists.detailInUse',
};
/** The ones that are already in the catalogue, by how each one is told apart */
const LINKS = ['also', 'groups', 'members'] as const;

/** How an artist is called, who else it is, and in which groups it is. Closes with `true` once it is saved */
@Component({
    selector: 'app-artist-dialog',
    imports: [...LL_DIALOG, ...LL_FORM_FIELD_DIRECTIVES, LlAlert, LlButton, LlInput, TranslocoPipe, WordPicker],
    template: `
        <form (submit)="$event.preventDefault(); save()">
            <ll-dialog-header>
                <h2 llDialogTitle>{{ 'artists.edit' | transloco: { name: label } }}</h2>
            </ll-dialog-header>
            <ll-dialog-content class="content">
                <ll-form-field>
                    <ll-label>{{ 'who.detail' | transloco }}</ll-label>
                    <input #apart llInput maxlength="60" autocomplete="off" [value]="detail()" (input)="detail.set(apart.value)" />
                    <ll-hint>{{ 'artists.detailHint' | transloco }}</ll-hint>
                </ll-form-field>
                <div class="field">
                    <app-word-picker
                        longest="200"
                        [label]="'artists.names' | transloco"
                        [known]="known()"
                        [words]="names()"
                        (wordsChange)="names.set($event)"
                    />
                    <p class="ll-body-sm surco-muted">{{ 'artists.namesHint' | transloco }}</p>
                </div>
                @if (joined().length) {
                    <ll-alert color="warning" icon="warning">{{
                        'artists.join' | transloco: { names: joined().join(', '), name: label }
                    }}</ll-alert>
                }
                @for (link of links; track link) {
                    <div class="field">
                        <app-word-picker
                            closed
                            longest="200"
                            [label]="'artists.' + link | transloco"
                            [known]="known()"
                            [words]="linked()[link]"
                            (wordsChange)="setLinked(link, $event)"
                        />
                        <p class="ll-body-sm surco-muted">{{ 'artists.' + link + 'Hint' | transloco }}</p>
                    </div>
                }
            </ll-dialog-content>
            <ll-dialog-actions>
                <button ll-button="text" type="button" (click)="ref.close()">{{ 'cancel' | transloco }}</button>
                <button ll-button="filled" type="submit" [loading]="working()">
                    {{ (joined().length ? 'artists.joinAndSave' : 'save') | transloco }}
                </button>
            </ll-dialog-actions>
        </form>
    `,
    styles: `
        .content,
        .field {
            display: grid;
            grid-template-columns: minmax(0, 1fr);
        }

        .content {
            gap: var(--ll-space-md);
        }

        .field {
            gap: 6px;
        }

        p {
            margin: 0;
        }
    `,
})
export class ArtistDialog {
    protected readonly ref = inject<DialogRef<boolean>>(DialogRef);
    /** As it is now */
    protected readonly data = inject<ArtistNames>(LL_DIALOG_DATA);
    private readonly api = inject(CommonTokens.API);
    private readonly feedback = inject(FeedbackService);
    private readonly people = inject(CatalogStore).people;

    protected readonly label = labelOf(this.data);
    protected readonly links = LINKS;
    protected readonly detail = signal(this.data.detail ?? '');
    protected readonly working = signal(false);
    protected readonly names = signal(this.data.names);
    protected readonly linked = signal(
        Object.fromEntries(LINKS.map((link) => [link, this.data[link].map(labelOf)])) as Record<
            (typeof LINKS)[number],
            string[]
        >,
    );
    /** All the artists but this one */
    private readonly others = computed(() => this.people().all.filter(({ id }) => id && id !== this.data.id));
    protected readonly known = computed(() => this.others().map(labelOf));
    /** They are artists now, and they are going to be this one */
    protected readonly joined = computed(() => {
        const names = new Set(this.names().map(keyOf));

        return this.others().flatMap((one) => (names.has(keyOf(one.name)) || names.has(keyOf(labelOf(one))) ? labelOf(one) : []));
    });

    protected setLinked(link: (typeof LINKS)[number], names: string[]) {
        this.linked.update((linked) => ({ ...linked, [link]: names }));
    }

    private refsOf(link: (typeof LINKS)[number]): ArtistRef[] {
        const ids = new Map([...this.data[link], ...this.others()].map((one) => [labelOf(one), one.id!]));

        return this.linked()[link].map((label) => ({ id: ids.get(label)! }));
    }

    protected async save() {
        this.working.set(true);
        const saved = await this.feedback.attempt(
            () =>
                this.api.catalog.setNames(this.data.id, {
                    ...{ names: this.names(), detail: this.detail().replace(/;/g, ',').trim() },
                    ...{ also: this.refsOf('also'), groups: this.refsOf('groups'), members: this.refsOf('members') },
                    ...(this.joined().length && { join: true }),
                }),
            (error) => ERRORS[(error as { code?: string }).code ?? ''] ?? 'error',
        );
        this.working.set(false);

        if (saved) {
            this.ref.close(true);
        }
    }
}
