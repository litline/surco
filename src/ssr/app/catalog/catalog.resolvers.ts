import { inject } from '@angular/core';
import { RedirectCommand, ResolveFn, Router } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { CatalogStore } from './stores/catalog.store';
import { ImportsStore } from './stores/imports.store';
import { ViewsStore } from './stores/views.store';

/** Whoever only listens goes to the records. The API would say no anyway */
const forCurators =
    (load: (store: CatalogStore, id: string, views: ViewsStore) => Promise<unknown>): ResolveFn<boolean> =>
    async ({ params }) => {
        const session = inject(SessionStore);
        const store = inject(CatalogStore);
        const views = inject(ViewsStore);
        const router = inject(Router);

        if (session.curates()) {
            await load(store, params['id'], views);
        } else if (session.state() === 'ready') {
            return new RedirectCommand(router.parseUrl('/'));
        }

        return true;
    };

export const catalogResolver = forCurators((store) => store.load());

/** Whoever keeps the catalogue without bringing songs goes to it */
const forUploaders =
    (resolver: ResolveFn<boolean>): ResolveFn<boolean> =>
    (route, state) =>
        inject(SessionStore).curates() && !inject(SessionStore).uploads()
            ? new RedirectCommand(inject(Router).parseUrl('/catalog'))
            : resolver(route, state);

export const uploadResolver = forUploaders(catalogResolver);
export const importsResolver: ResolveFn<boolean> = forUploaders((route, state) => {
    const imports = inject(ImportsStore);

    return forCurators(() => imports.load())(route, state);
});
export const catalogAlbumResolver = forCurators((store, id) => store.loadAlbum(id));
export const viewsResolver = forCurators((_store, _id, views) => views.load());
export const vocabularyResolver = forCurators((store) => store.loadVocabulary());
