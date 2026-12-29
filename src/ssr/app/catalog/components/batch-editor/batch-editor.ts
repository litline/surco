import { Component, computed, input, output, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_AUTOCOMPLETE } from '@litline/design/autocomplete';
import { LlButton } from '@litline/design/button';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { keyOf } from '../../../../../music/key-of.function';

import { IChanges } from '../../stores/uploads.store';
import { WordPicker } from '../word-picker/word-picker';

/** What is going to be written in several records at once. What is empty is not changed */
@Component({
    selector: 'app-batch-editor',
    imports: [...LL_AUTOCOMPLETE, ...LL_FORM_FIELD_DIRECTIVES, LlButton, LlInput, LlOption, TranslocoPipe, WordPicker],
    template: `
        <div class="fields">
            <ll-form-field>
                <ll-label>{{ 'editor.artist' | transloco }}</ll-label>
                <input
                    #name
                    llInput
                    maxlength="200"
                    autocomplete="off"
                    [llAutocomplete]="names"
                    [value]="artist()"
                    (input)="artist.set(name.value)"
                />
                <ll-hint>{{ 'uploads.batch.artistHint' | transloco }}</ll-hint>
            </ll-form-field>
            <ll-autocomplete #names (optionSelected)="artist.set($any($event.option.value()))">
                @for (one of artists(); track one) {
                    <ll-option [value]="one">{{ one }}</ll-option>
                }
            </ll-autocomplete>
            <app-word-picker [label]="'editor.genres' | transloco" [known]="known().genres" [(words)]="genres" />
            <app-word-picker [label]="'editor.tags' | transloco" [known]="known().tags" [(words)]="tags" />
        </div>
        <button ll-button="filled" type="button" [disabled]="empty()" (click)="apply()">
            {{ 'uploads.batch.apply' | transloco: { count: count() } }}
        </button>
    `,
    styles: `
        :host {
            display: grid;
            justify-items: start;
            gap: var(--ll-space-md);
            padding-block: var(--ll-space-md);
        }

        .fields {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
            align-items: start;
            gap: var(--ll-space-md);
            width: 100%;
        }

        ll-autocomplete {
            display: none;
        }
    `,
})
export class BatchEditor {
    public readonly count = input.required<number>();
    public readonly known = input.required<Record<'artists' | 'genres' | 'tags', string[]>>();
    public readonly applied = output<IChanges>();

    protected readonly artist = signal('');
    protected readonly genres = signal<string[]>([]);
    protected readonly tags = signal<string[]>([]);
    protected readonly empty = computed(() => !this.artist().trim() && !this.genres().length && !this.tags().length);
    protected readonly artists = computed(() =>
        this.known()
            .artists.filter((name) => keyOf(name).includes(keyOf(this.artist())) && name !== this.artist())
            .slice(0, 20),
    );

    protected apply() {
        const artist = this.artist().trim();

        this.applied.emit({ ...(artist && { artist }), genres: this.genres(), tags: this.tags() });
        this.artist.set('');
        this.genres.set([]);
        this.tags.set([]);
    }
}
