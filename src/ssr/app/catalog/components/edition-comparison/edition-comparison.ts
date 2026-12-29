import { Component, computed, inject, model, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { Edition } from '@package';

import { DurationPipe } from '@common/pipes/duration.pipe';

import { IAlbumDraft } from '../../../../../music/album-draft.interface';
import { acceptDifferences, compareEdition, IDifference } from '../../../../../music/compare-edition.function';
import { CatalogStore } from '../../stores/catalog.store';

type State = { kind: 'asking' | 'failed' | 'idle' | 'none' } | { kind: 'found'; edition: Edition };

/** What MusicBrainz says in another way. Each thing is accepted by itself, and nothing waits for its answer */
@Component({
    selector: 'app-edition-comparison',
    imports: [DurationPipe, LlButton, LlIcon, TranslocoPipe],
    templateUrl: './edition-comparison.html',
    styleUrl: './edition-comparison.scss',
})
export class EditionComparison {
    private readonly catalog = inject(CatalogStore);

    public readonly album = model.required<IAlbumDraft>();

    protected readonly state = signal<State>({ kind: 'idle' });
    protected readonly compared = computed(() => {
        const now = this.state();

        return now.kind === 'found' ? compareEdition(this.album(), now.edition) : undefined;
    });
    protected readonly canAsk = computed(() => {
        const { title, artist, songs } = this.album();

        return !!title.trim() && !!artist.trim() && !!songs.length;
    });

    protected async ask() {
        const { title, artist, songs } = this.album();
        const { person } = this.catalog.people().who(artist, this.album());
        // What tells it apart is only known here once it is saved
        const name = person && !person.id ? person.name : artist;

        this.state.set({ kind: 'asking' });
        this.state.set(
            await this.catalog
                .editionOf({
                    ...{ title: title.trim(), artist: name.trim() },
                    songs: songs.map((song) => ({
                        ...{ title: song.title.trim() || '-', disc: song.disc },
                        ...{ track: song.track, duration: song.duration },
                    })),
                })
                .then(
                    (edition): State => (edition ? { kind: 'found', edition } : { kind: 'none' }),
                    (): State => ({ kind: 'failed' }),
                ),
        );
    }

    protected accept(differences: IDifference[]) {
        this.album.update((album) => acceptDifferences(album, differences));
    }
}
