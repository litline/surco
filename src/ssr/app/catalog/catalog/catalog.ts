import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlBadge } from '@litline/design/badge';
import { LlButton } from '@litline/design/button';
import { LlOption } from '@litline/design/core';
import { LL_FORM_FIELD_DIRECTIVES } from '@litline/design/form-field';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LlInput } from '@litline/design/input';
import { LlSelect } from '@litline/design/select';
import { LlTabLink, LlTabNavBar } from '@litline/design/tabs';

import { CatalogAlbum } from '@package';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { DurationPipe } from '@common/pipes/duration.pipe';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { labelOf } from '../../../../music/label-of.function';

import { IFilter, ORDERS, searchCatalog, UNSURE, WITH_NOTE } from '../functions/search-catalog.function';
import { CatalogStore } from '../stores/catalog.store';

const PLACES = ['draft', 'published', 'withdrawn', 'loose', 'trashed'] as const;

type Place = (typeof PLACES)[number];

/** Every record, by how it is, and the files that are in none */
@Component({
    selector: 'app-catalog',
    imports: [
        ...LL_FORM_FIELD_DIRECTIVES,
        AlbumCover,
        BytesPipe,
        DurationPipe,
        JoinPipe,
        LlAlert,
        LlBadge,
        LlButton,
        LlGlyph,
        LlIcon,
        LlInput,
        LlOption,
        LlSelect,
        LlTabLink,
        LlTabNavBar,
        RouterLink,
        TranslocoPipe,
    ],
    templateUrl: './catalog.html',
    styleUrl: './catalog.scss',
})
export class CatalogPage {
    /** `?place=trashed` */
    public readonly place = input<string>();

    private readonly feedback = inject(FeedbackService);

    protected readonly catalog = inject(CatalogStore);
    protected readonly session = inject(SessionStore);
    protected readonly checking = signal(false);
    protected readonly tabs = computed(() =>
        PLACES.map((place) => ({
            place,
            count: this.albumsIn(place).length + this.filesIn(place).length,
        })),
    );
    /** Without saying which one, the first one with something */
    protected readonly here = computed(
        () =>
            PLACES.find((place) => place === this.place()) ??
            this.tabs().find(({ count }) => count)?.place ??
            'published',
    );
    protected readonly orders = ORDERS;
    protected readonly withNote = WITH_NOTE;
    protected readonly unsure = UNSURE;
    protected readonly labelOf = labelOf;
    /** By what is said outside, their songs are of several artists with the same name */
    protected readonly mixed = computed(() => this.catalog.people().all.filter(({ mixed }) => mixed));
    protected readonly filter = signal<IFilter>({ text: '', artist: '', warning: '', order: 'updated' });
    private readonly inPlace = computed(() => this.albumsIn(this.here()));
    protected readonly albums = computed(() => searchCatalog(this.inPlace(), this.filter()));
    /** With a few there is nothing to look for */
    protected readonly canSearch = computed(() => this.inPlace().length > 1);
    /** Only what would find something */
    protected readonly artists = computed(() =>
        [...new Set(this.inPlace().map(({ artist }) => labelOf(artist)))].sort((one, other) => one.localeCompare(other)),
    );
    protected readonly warnings = computed(() => [
        ...new Set(this.inPlace().flatMap((album) => album.warnings.map(({ code }) => code))),
    ]);
    protected readonly doubted = computed(() => this.inPlace().some(({ unsure }) => unsure.length));
    protected readonly noted = computed(() => this.inPlace().some(({ note }) => note));
    protected readonly files = computed(() => this.filesIn(this.here()));

    protected set(changes: Partial<IFilter>) {
        this.filter.update((filter) => ({ ...filter, ...changes }));
    }

    protected async check() {
        this.checking.set(true);
        await this.feedback.attempt(() => this.catalog.check());
        this.checking.set(false);
    }

    protected restore(id: string) {
        return this.feedback.attempt(() => this.catalog.restoreFile(id));
    }

    protected async delete(id: string) {
        if (await this.feedback.attempt(() => this.catalog.deleteFile(id))) {
            this.feedback.done('catalog.trashed', {}, () => void this.restore(id));
        }
    }

    private albumsIn(place: Place): CatalogAlbum[] {
        return this.catalog.albums().filter(({ state }) => state === place);
    }

    private filesIn(place: Place) {
        return place === 'loose' ? this.catalog.loose() : place === 'trashed' ? this.catalog.trash() : [];
    }
}
