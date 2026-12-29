import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlGlyph, LlGlyphName } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';

import { currentUrl } from '@common/functions/current-url.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';
import { SessionStore } from '@common/stores/session.store';

import { CatalogStore } from '../../../catalog/stores/catalog.store';
import { UploadsStore } from '../../../catalog/stores/uploads.store';

interface IItem {
    path: string;
    icon?: string;
    glyph?: LlGlyphName;
    label: string;
    meta: string;
}

/** The screens. Only the curators have the last ones. At the bottom of the window in phones */
@Component({
    selector: 'app-nav',
    imports: [BytesPipe, LlGlyph, LlIcon, RouterLink, TranslocoPipe],
    templateUrl: './app-nav.html',
    styleUrl: './app-nav.scss',
})
export class AppNav {
    protected readonly catalog = inject(CatalogStore);
    protected readonly uploads = inject(UploadsStore);

    private readonly url = currentUrl();

    protected readonly session = inject(SessionStore);

    protected readonly items = computed<IItem[]>(() => [
        { path: '/', icon: 'home', label: 'home.title', meta: '' },
        { path: '/artists', icon: 'artist', label: 'artists.title', meta: '' },
        { path: '/search', icon: 'search', label: 'search.title', meta: '' },
        { path: '/explore', icon: 'explore', label: 'explore.title', meta: '' },
        { path: '/mine', glyph: 'playlist', label: 'mine.title', meta: '' },
        { path: '/downloads', glyph: 'offline', label: 'downloads.title', meta: '' },
        ...(this.session.curates() ? this.ofCurators() : []),
    ]);
    protected readonly here = computed(() => {
        const [path] = this.url().split(/[?#]/);

        return path === '/catalog/upload' ? path : `/${path.split('/')[1]}`.replace(/^\/(albums|views)$/, '/');
    });

    private readonly ofCurators = computed(() => {
        const progress = this.uploads.progress();
        const drafts = this.uploads.drafts().length;

        return [
            { path: '/catalog', icon: 'library_music', label: 'catalog.title', meta: '' },
            ...(this.session.uploads()
                ? [
                      {
                          path: '/catalog/upload',
                          icon: 'upload',
                          label: 'uploads.title',
                          meta: progress ? `${progress.percent} %` : drafts ? `${drafts}` : '',
                      },
                  ]
                : []),
        ];
    });
}
