import { booleanAttribute, Component, computed, inject, input, output, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LL_AUTOCOMPLETE, LlAutocompleteSelectedEvent } from '@litline/design/autocomplete';
import { LlOption } from '@litline/design/core';
import { LlCover } from '@litline/design/cover';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';

import { coverUrl } from '@common/functions/cover-url.function';

import { keyOf } from '../../../../../music/key-of.function';
import { labelOf } from '../../../../../music/label-of.function';
import { uniqueNames } from '../../../../../music/split-artists.function';

import { CatalogStore } from '../../stores/catalog.store';
import { ArtistFacts } from '../artist-facts/artist-facts';
import { injectNamesake } from '../namesake-dialog/inject-namesake.function';

const MOST = 20;

export interface INamed {
    names: string[];
    /** The one that was chosen from the list: there is no doubt about who it is */
    sure?: string;
}

type Choice = string | { another: string };

/**
 * Who it is, among the ones that there are or anybody else. With `several`, a cell with all the ones of a song: they are
 * written with `;` between them, and it suggests the last one
 */
@Component({
    selector: 'app-artist-field',
    imports: [
        ...LL_AUTOCOMPLETE,
        ...LL_FORM_FIELD_DIRECTIVES,
        ArtistFacts,
        LlCover,
        LlInput,
        LlOption,
        TranslocoPipe,
    ],
    templateUrl: './artist-field.html',
    styleUrl: './artist-field.scss',
})
export class ArtistField {
    public readonly label = input.required<string>();
    public readonly names = input.required<string[]>();
    public readonly several = input(false, { transform: booleanAttribute });
    public readonly hint = input('');
    public readonly required = input(false, { transform: booleanAttribute });
    /** What is said is wrong, and not only a help */
    public readonly wrong = input(false);
    /** Nobody knows them yet, but they are suggested */
    public readonly words = input<string[]>([]);
    public readonly named = output<INamed>();

    private readonly people = inject(CatalogStore).people;
    private readonly askNamesake = injectNamesake();

    protected readonly coverUrl = coverUrl;
    protected readonly labelOf = labelOf;
    protected readonly text = computed(() => this.names().join('; '));
    /** What is being written. Without anybody there, nothing is suggested: a record can have a lot of songs */
    protected readonly query = signal<string | undefined>(undefined);
    private readonly pieces = computed(() => {
        const pieces = this.several() ? (this.query() ?? '').split(';') : [this.query() ?? ''];

        return { before: uniqueNames(pieces.slice(0, -1)), last: pieces.at(-1)!.trim() };
    });
    protected readonly found = computed(() => {
        if (this.query() === undefined) {
            return [];
        }

        const { before, last } = this.pieces();
        const key = keyOf(last);
        const taken = new Set(before.map(keyOf));
        const namesakes = this.people().called(last);

        // Who is written there does not have to be chosen, unless it can be another one
        if (namesakes.length < 2) {
            taken.add(key);
        }

        const known = this.people().all.filter(
            (one) => !taken.has(keyOf(labelOf(one))) && [labelOf(one), ...(one.names ?? [])].some((name) => keyOf(name).includes(key)),
        );

        return [...namesakes.filter((one) => known.includes(one)), ...known.filter((one) => !namesakes.includes(one))].slice(0, MOST);
    });
    protected readonly fresh = computed(() => {
        const { before, last } = this.pieces();
        const taken = new Set([...before, last].map(keyOf));

        return this.query() === undefined
            ? []
            : this.words()
                  .filter((name) => keyOf(name).includes(keyOf(last)) && !taken.has(keyOf(name)) && !this.people().called(name).length)
                  .slice(0, MOST - this.found().length);
    });
    /** Somebody has this name, and it can be of one more */
    protected readonly another = computed(() => {
        const { last } = this.pieces();

        return this.query() === undefined ? undefined : this.people().sharedName(last);
    });

    /** What the field has once one of them is chosen */
    protected readonly write = (choice: Choice | null) =>
        [...this.pieces().before, typeof choice === 'string' ? choice : (choice?.another ?? '')].join('; ');

    protected type(text: string) {
        this.query.set(text);

        // Who is in a song is not known until everything is written
        if (!this.several()) {
            this.named.emit({ names: [text] });
        }
    }

    protected leave(text: string) {
        if (this.several()) {
            this.named.emit({ names: uniqueNames(text.split(';')) });
        }
    }

    protected async choose({ option }: LlAutocompleteSelectedEvent) {
        const choice = option.value() as Choice;
        const { before } = this.pieces();
        const sure = typeof choice === 'string' ? choice : await this.askNamesake(choice.another);

        if (sure) {
            this.named.emit({ names: uniqueNames([...before, sure]), sure });
        }
    }
}
