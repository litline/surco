import { inject } from '@angular/core';
import { RedirectCommand, ResolveFn, Router } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { CatalogStore } from './stores/catalog.store';

/** Whoever only listens goes to the records. The API would say no anyway */
const forCurators =
    (load: (store: CatalogStore, id: string) => Promise<unknown>): ResolveFn<boolean> =>
    async ({ params }) => {
        const session = inject(SessionStore);
        const store = inject(CatalogStore);
        const router = inject(Router);

        if (session.curates()) {
            await load(store, params['id']);
        } else if (session.state() === 'ready') {
            return new RedirectCommand(router.parseUrl('/'));
        }

        return true;
    };

export const catalogResolver = forCurators((store) => store.load());
export const catalogAlbumResolver = forCurators((store, id) => store.loadAlbum(id));
export const vocabularyResolver = forCurators((store) => store.loadVocabulary());
