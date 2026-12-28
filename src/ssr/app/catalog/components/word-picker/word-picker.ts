import { booleanAttribute, Component, computed, input, model, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_AUTOCOMPLETE } from '@litline/design/autocomplete';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { keyOf } from '../../../../../music/key-of.function';

const MOST = 50;

/** Some words, like the genres. The ones that are already used are suggested, and any other can be written */
@Component({
    selector: 'app-word-picker',
    imports: [...LL_AUTOCOMPLETE, ...LL_FORM_FIELD_DIRECTIVES, LlInput, LlOption, LlTag, LlTagSet, TranslocoPipe],
    template: `
        <ll-form-field>
            <ll-label>{{ label() }}</ll-label>
            <input
                #input
                llInput
                autocomplete="off"
                [attr.maxlength]="longest()"
                [placeholder]="(closed() ? 'editor.choose' : 'editor.words') | transloco"
                [llAutocomplete]="options"
                (input)="query.set(input.value)"
            />
        </ll-form-field>
        <ll-autocomplete
            #options
            autoActiveFirstOption
            (optionSelected)="add($any($event.option.value())); input.value = ''"
        >
            @for (word of found(); track word) {
                <ll-option [value]="word">{{ word }}</ll-option>
            }
            @if (fresh(); as word) {
                <ll-option [value]="word">{{ 'editor.newWord' | transloco: { word } }}</ll-option>
            }
        </ll-autocomplete>
        @if (words().length) {
            <ll-tag-set>
                @for (word of words(); track word) {
                    <ll-tag size="sm" removable (removed)="remove(word)">{{ word }}</ll-tag>
                }
            </ll-tag-set>
        }
    `,
    styles: `
        :host {
            display: grid;
            align-content: start;
            gap: 10px;
        }
    `,
})
export class WordPicker {
    public readonly label = input.required<string>();
    public readonly known = input<string[]>([]);
    /** Only the ones that there are */
    public readonly closed = input(false, { transform: booleanAttribute });
    public readonly longest = input('50');
    public readonly words = model<string[]>([]);

    protected readonly query = signal('');
    protected readonly found = computed(() => {
        const query = keyOf(this.query());
        const chosen = new Set(this.words().map(keyOf));

        return this.known()
            .filter((word) => keyOf(word).includes(query) && !chosen.has(keyOf(word)))
            .slice(0, MOST);
    });
    /** Neither capitals nor accents make another one */
    protected readonly fresh = computed(() => {
        const word = this.query().trim().replace(/\s+/g, ' ');

        return this.closed() || [...this.known(), ...this.words()].some((one) => keyOf(one) === keyOf(word)) ? '' : word;
    });

    protected add(word: string) {
        this.query.set('');
        this.words.update((words) => [...words, word]);
    }

    protected remove(word: string) {
        this.words.update((words) => words.filter((one) => one !== word));
    }
}
