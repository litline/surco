import { DialogRef } from '@angular/cdk/dialog';
import { Component, computed, inject, signal } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCheckbox } from '@litline/design/checkbox';
import { LL_DIALOG, LL_DIALOG_DATA } from '@litline/design/dialog';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlInput } from '@litline/design/input';
import { LL_RADIO } from '@litline/design/radio';

import { ArtistNames, ArtistRef } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';

import { labelOf } from '../../../../../music/label-of.function';

import { CatalogStore } from '../../stores/catalog.store';
import { ArtistFacts } from '../artist-facts/artist-facts';

export interface ISplit {
    /** Who has them now */
    id: string;
    label: string;
    albums: string[];
}

const NEW = 'new';

/** The records of an artist that are of another one with the same name. Closes with who has them now */
@Component({
    selector: 'app-split-dialog',
    imports: [
        ...LL_DIALOG,
        ...LL_FORM_FIELD_DIRECTIVES,
        ...LL_RADIO,
        ArtistFacts,
        JoinPipe,
        LlAlert,
        LlButton,
        LlCheckbox,
        LlInput,
        TranslocoPipe,
    ],
    templateUrl: './split-dialog.html',
    styleUrl: './split-dialog.scss',
})
export class SplitDialog {
    protected readonly ref = inject<DialogRef<ISplit>>(DialogRef);
    protected readonly data = inject<ArtistNames>(LL_DIALOG_DATA);
    private readonly api = inject(CommonTokens.API);
    private readonly feedback = inject(FeedbackService);
    private readonly people = inject(CatalogStore).people;

    protected readonly name = labelOf(this.data);
    protected readonly labelOf = labelOf;
    protected readonly another = NEW;
    protected readonly working = signal(false);
    protected readonly chosen = signal<string[]>([]);
    /** The others with its name, that can already be the ones of these records */
    protected readonly others = computed(() => this.people().namesakes(this.data).filter(({ id }) => id && id !== this.data.id));
    protected readonly to = signal(this.others()[0]?.id ?? NEW);
    protected readonly detail = signal(this.people().nextDetail(this.data.name));
    protected readonly fresh = computed(() => ({ name: this.data.name, detail: this.detail().replace(/;/g, ',').trim() }));
    protected readonly taken = computed(() => this.to() === NEW && this.people().has(labelOf(this.fresh())));
    protected readonly ready = computed(
        () => !!this.chosen().length && (this.to() !== NEW || (!!this.fresh().detail && !this.taken())),
    );
    /** Nothing would be left here: it is only another way to tell it apart */
    protected readonly all = computed(() => this.chosen().length === this.data.records.length);

    protected choose(id: string, on: boolean) {
        this.chosen.update((ids) => (on ? [...ids, id] : ids.filter((one) => one !== id)));
    }

    protected async save() {
        if (!this.ready()) {
            return;
        }

        const albums = this.chosen();
        const to: ArtistRef = this.to() === NEW ? this.fresh() : { id: this.to() };

        this.working.set(true);
        await this.feedback.attempt(async () => {
            const { id, name, detail } = await this.api.catalog.split(this.data.id, { to, albums });

            this.ref.close({ id, label: labelOf({ name, detail }), albums });
        });
        this.working.set(false);
    }
}
