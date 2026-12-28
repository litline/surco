import { Routes } from '@angular/router';

import { sessionResolver } from '@common/resolvers/session.resolver';
import { translationResolver } from '@common/resolvers/translation-resolver';

import { catalogAlbumResolver, catalogResolver, vocabularyResolver } from './catalog/catalog.resolvers';
import { Layout } from './layout/layout';
import { albumResolver, albumsResolver } from './music/music.resolvers';

export const routes: Routes = [
    {
        path: '',
        resolve: { translation: translationResolver, session: sessionResolver },
        children: [
            {
                path: '',
                component: Layout,
                // The resolvers come after the session of the route above
                children: [
                    {
                        path: '',
                        pathMatch: 'full',
                        resolve: { albums: albumsResolver },
                        loadComponent: () => import('./music/albums/albums').then((c) => c.Albums),
                    },
                    {
                        path: 'albums/:id',
                        resolve: { album: albumResolver },
                        loadComponent: () => import('./music/album/album').then((c) => c.AlbumPage),
                    },
                    {
                        path: 'catalog',
                        resolve: { catalog: catalogResolver },
                        loadComponent: () => import('./catalog/catalog/catalog').then((c) => c.CatalogPage),
                    },
                    {
                        path: 'catalog/upload',
                        resolve: { catalog: catalogResolver, vocabulary: vocabularyResolver },
                        loadComponent: () => import('./catalog/upload/upload').then((c) => c.UploadPage),
                    },
                    {
                        path: 'catalog/albums/:id',
                        resolve: { album: catalogAlbumResolver, vocabulary: vocabularyResolver },
                        // Another one is another screen: nothing of the one of before can stay
                        runGuardsAndResolvers: 'always',
                        loadComponent: () => import('./catalog/album/album').then((c) => c.CatalogAlbumPage),
                    },
                    { path: '**', redirectTo: '' },
                ],
            },
        ],
    },
];
