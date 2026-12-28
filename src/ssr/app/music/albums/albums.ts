import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlCoverTile } from '@litline/design/cover';
import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';

import { coverUrl } from '@common/functions/cover-url.function';
import { SessionStore } from '@common/stores/session.store';

import { MusicStore } from '../music.store';

/** Every record, the last ones first */
@Component({
    selector: 'app-albums',
    imports: [LlAlert, LlButton, LlCoverTile, LlGlyph, LlIcon, RouterLink, TranslocoPipe],
    templateUrl: './albums.html',
    styleUrl: './albums.scss',
})
export class Albums {
    private readonly music = inject(MusicStore);

    protected readonly coverUrl = coverUrl;
    protected readonly session = inject(SessionStore);
    protected readonly failed = computed(() => typeof this.music.albums() === 'string');
    protected readonly albums = computed(() => {
        const albums = this.music.albums();

        return Array.isArray(albums) ? albums : [];
    });
}
