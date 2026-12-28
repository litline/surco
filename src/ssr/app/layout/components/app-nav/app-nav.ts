import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlGlyph } from '@litline/design/glyph';
import { LlIcon } from '@litline/design/icon';

import { currentUrl } from '@common/functions/current-url.function';
import { BytesPipe } from '@common/pipes/bytes.pipe';

import { CatalogStore } from '../../../catalog/stores/catalog.store';
import { UploadsStore } from '../../../catalog/stores/uploads.store';

/** The screens of who keeps the catalogue. At the bottom of the window in phones */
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

    protected readonly items = computed(() => {
        const progress = this.uploads.progress();
        const drafts = this.uploads.drafts().length;

        return [
            { path: '/', icon: 'album', label: 'albums.title', meta: '' },
            { path: '/catalog', icon: 'library_music', label: 'catalog.title', meta: '' },
            {
                path: '/catalog/upload',
                icon: 'upload',
                label: 'uploads.title',
                meta: progress ? `${progress.percent} %` : drafts ? `${drafts}` : '',
            },
        ];
    });
    protected readonly here = computed(() => {
        const [path] = this.url().split(/[?#]/);

        return path === '/catalog/upload' ? path : path.startsWith('/catalog') ? '/catalog' : '/';
    });
}
