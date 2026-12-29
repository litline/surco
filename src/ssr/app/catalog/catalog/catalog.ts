import { Component, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlBadge } from '@litline/design/badge';
import { LlButton } from '@litline/design/button';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';
import { LlTabLink, LlTabNavBar } from '@litline/design/tabs';

import { CatalogAlbum } from '@package';

import { AlbumCover } from '@common/components/album-cover/album-cover';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { DurationPipe } from '@common/pipes/duration.pipe';
import { JoinPipe } from '@common/pipes/join.pipe';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { CatalogStore } from '../stores/catalog.store';

const PLACES = ['draft', 'published', 'withdrawn', 'loose', 'trashed'] as const;

type Place = (typeof PLACES)[number];

/** Every record, by how it is, and the files that are in none */
@Component({
    selector: 'app-catalog',
    imports: [
        AlbumCover,
        BytesPipe,
        DurationPipe,
        JoinPipe,
        LlAlert,
        LlBadge,
        LlButton,
        LlGlyph,
        LlIcon,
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
    protected readonly albums = computed(() => this.albumsIn(this.here()));
    protected readonly files = computed(() => this.filesIn(this.here()));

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
