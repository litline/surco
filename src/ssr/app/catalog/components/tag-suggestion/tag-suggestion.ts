import { booleanAttribute, Component, inject, input, linkedSignal, output } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';
import { LlTag, LlTagSet } from '@litline/design/tag';

import { Suggestion } from '@package';

import { ILabels } from '../../functions/complete-labels.function';
import { CatalogStore } from '../../stores/catalog.store';

/** The first ones are the most said. More than these are for somebody to choose them */
const CHOSEN = 2;

type State = { kind: 'asking' | 'failed' | 'idle' | 'none' } | { kind: 'found'; suggestion: Suggestion; genres: string[] };

/** What is said outside of a record, for who keeps the catalogue to choose. What is inside is shown until it asks */
@Component({
    selector: 'app-tag-suggestion',
    imports: [LlButton, LlIcon, LlTag, LlTagSet, TranslocoPipe],
    templateUrl: './tag-suggestion.html',
    styleUrl: './tag-suggestion.scss',
})
export class TagSuggestion {
    private readonly catalog = inject(CatalogStore);

    /** Its id */
    public readonly album = input.required<string>();
    /** It is saved as soon as it is accepted */
    public readonly saves = input(false, { transform: booleanAttribute });
    public readonly working = input(false);
    public readonly accepted = output<ILabels>();

    /** Another record begins again */
    protected readonly state = linkedSignal<string, State>({ source: this.album, computation: () => ({ kind: 'idle' }) });

    public async ask() {
        const id = this.album();

        this.state.set({ kind: 'asking' });

        const state = await this.catalog.suggestionFor(id).then(
            (suggestion): State =>
                suggestion ? { kind: 'found', suggestion, genres: suggestion.genres.slice(0, CHOSEN) } : { kind: 'none' },
            (): State => ({ kind: 'failed' }),
        );

        if (this.album() === id) {
            this.state.set(state);
        }
    }

    protected toggle(genre: string) {
        this.state.update((state) =>
            state.kind === 'found'
                ? {
                      ...state,
                      // As they are said, and not as they are pressed
                      genres: state.suggestion.genres.filter((one) => state.genres.includes(one) !== (one === genre)),
                  }
                : state,
        );
    }

    protected accept({ released }: Suggestion, genres: string[]) {
        this.accepted.emit({ genres, ...(released && { released }) });
    }
}
