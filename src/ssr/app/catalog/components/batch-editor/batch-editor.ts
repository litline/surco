import { Component, computed, input, output, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';

import { IChanges } from '../../stores/uploads.store';
import { ArtistField } from '../artist-field/artist-field';
import { WordPicker } from '../word-picker/word-picker';

/** What is going to be written in several records at once. What is empty is not changed */
@Component({
    selector: 'app-batch-editor',
    imports: [ArtistField, LlButton, TranslocoPipe, WordPicker],
    template: `
        <div class="fields">
            <app-artist-field
                [label]="'editor.artist' | transloco"
                [hint]="'uploads.batch.artistHint' | transloco"
                [names]="[artist()]"
                [words]="known().artists"
                (named)="artist.set($event.names[0]); sure.set(!!$event.sure)"
            />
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
    `,
})
export class BatchEditor {
    public readonly count = input.required<number>();
    public readonly known = input.required<Record<'artists' | 'genres' | 'tags', string[]>>();
    public readonly applied = output<IChanges>();

    protected readonly artist = signal('');
    /** It was chosen from the list, and not only written */
    protected readonly sure = signal(false);
    protected readonly genres = signal<string[]>([]);
    protected readonly tags = signal<string[]>([]);
    protected readonly empty = computed(() => !this.artist().trim() && !this.genres().length && !this.tags().length);

    protected apply() {
        const artist = this.artist().trim();

        this.applied.emit({ ...(artist && { artist, sure: this.sure() }), genres: this.genres(), tags: this.tags() });
        this.artist.set('');
        this.genres.set([]);
        this.tags.set([]);
    }
}
