import { Component, computed, inject, signal, viewChildren } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { CatalogAlbum } from '@package';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';

import { TagSuggestion } from '../components/tag-suggestion/tag-suggestion';
import { ILabels } from '../functions/complete-labels.function';
import { CatalogStore } from '../stores/catalog.store';

/** At once. Each one is a question to somebody who only answers one each second */
const MOST = 20;

/** The records with something to say about their songs, one after the other */
@Component({
    selector: 'app-review',
    imports: [
        AlbumCover,
        JoinPipe,
        LlAlert,
        LlButton,
        LlIcon,
        LlIconButton,
        RouterLink,
        TagSuggestion,
        TranslocoPipe,
    ],
    templateUrl: './review.html',
    styleUrl: './review.scss',
})
export class ReviewPage {
    private readonly feedback = inject(FeedbackService);
    private readonly suggestions = viewChildren(TagSuggestion);

    protected readonly catalog = inject(CatalogStore);
    protected readonly most = MOST;
    protected readonly albums = computed(() => this.catalog.unlabelled().slice(0, MOST));
    protected readonly asking = signal(false);
    /** The one that is being saved */
    protected readonly saving = signal<string | undefined>(undefined);

    protected async askAll() {
        if (this.asking()) {
            return this.asking.set(false);
        }

        this.asking.set(true);

        for (const one of this.suggestions()) {
            if (!this.asking()) {
                return;
            }

            await one.ask();
        }

        this.asking.set(false);
    }

    protected async complete({ id, title }: CatalogAlbum, labels: ILabels) {
        this.saving.set(id);

        await this.feedback.attempt(async () => {
            const { unlabelled } = await this.catalog.complete(id, labels);

            this.feedback.tell(unlabelled ? 'catalog.review.still' : 'catalog.review.done', { title });
        });

        this.saving.set(undefined);
    }
}
