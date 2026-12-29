import { Routes } from '@angular/router';

import { installersResolver } from '@common/resolvers/installers.resolver';
import { sessionResolver } from '@common/resolvers/session.resolver';
import { translationResolver } from '@common/resolvers/translation-resolver';

import {
    catalogAlbumResolver,
    catalogResolver,
    importsResolver,
    uploadResolver,
    viewsResolver,
    vocabularyResolver,
} from './catalog/catalog.resolvers';
import { Layout } from './layout/layout';
import { listResolver, mineResolver } from './mine/mine.resolvers';
import {
    albumResolver,
    albumsResolver,
    artistResolver,
    artistsResolver,
    choosing,
    discoverResolver,
    exploreResolver,
    homeResolver,
    searchResolver,
    viewResolver,
} from './music/music.resolvers';

export const routes: Routes = [
    {
        path: '',
        resolve: { translation: translationResolver, session: sessionResolver, installers: installersResolver },
        children: [
            {
                path: '',
                component: Layout,
                resolve: { mine: mineResolver },
                // The resolvers come after the session of the route above
                children: [
                    {
                        path: '',
                        pathMatch: 'full',
                        resolve: { home: homeResolver },
                        loadComponent: () => import('./music/home/home').then((c) => c.Home),
                    },
                    {
                        path: 'albums',
                        resolve: { albums: albumsResolver },
                        loadComponent: () => import('./music/albums/albums').then((c) => c.Albums),
                    },
                    {
                        path: 'albums/:id',
                        resolve: { album: albumResolver },
                        loadComponent: () => import('./music/album/album').then((c) => c.AlbumPage),
                    },
                    {
                        path: 'artists',
                        resolve: { artists: artistsResolver },
                        loadComponent: () => import('./music/artists/artists').then((c) => c.Artists),
                    },
                    {
                        path: 'artists/:id',
                        resolve: { artist: artistResolver },
                        loadComponent: () => import('./music/artist/artist').then((c) => c.ArtistPage),
                    },
                    {
                        path: 'views/:id',
                        resolve: { view: viewResolver },
                        loadComponent: () => import('./music/view/view').then((c) => c.ViewPage),
                    },
                    {
                        path: 'search',
                        // What is looked for is in the address
                        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
                        resolve: { found: searchResolver },
                        loadComponent: () => import('./music/search/search').then((c) => c.Search),
                    },
                    {
                        path: 'explore',
                        canActivate: [choosing],
                        resolve: { explore: discoverResolver },
                        loadComponent: () => import('./music/discover/discover').then((c) => c.Discover),
                    },
                    {
                        path: 'explore/songs',
                        // What is looked for is in the address
                        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
                        resolve: { songs: exploreResolver },
                        loadComponent: () => import('./music/explore/explore').then((c) => c.Explore),
                    },
                    {
                        path: 'mine',
                        // Another device may have changed it
                        resolve: { mine: mineResolver },
                        loadComponent: () => import('./mine/mine/mine').then((c) => c.MinePage),
                    },
                    {
                        path: 'mine/:id',
                        resolve: { list: listResolver },
                        loadComponent: () => import('./mine/list/list').then((c) => c.ListPage),
                    },
                    {
                        path: 'now',
                        loadComponent: () => import('./player/now/now').then((c) => c.Now),
                    },
                    {
                        path: 'downloads',
                        loadComponent: () => import('./device/downloads/downloads').then((c) => c.DownloadsPage),
                    },
                    {
                        path: 'settings',
                        loadComponent: () => import('./settings/settings').then((c) => c.SettingsPage),
                    },
                    {
                        path: 'admin',
                        loadComponent: () => import('./admin/admin').then((c) => c.Admin),
                    },
                    {
                        path: 'catalog',
                        resolve: { catalog: catalogResolver, vocabulary: vocabularyResolver },
                        loadComponent: () => import('./catalog/catalog/catalog').then((c) => c.CatalogPage),
                    },
                    {
                        path: 'catalog/upload',
                        resolve: { catalog: uploadResolver, vocabulary: vocabularyResolver },
                        loadComponent: () => import('./catalog/upload/upload').then((c) => c.UploadPage),
                    },
                    {
                        path: 'catalog/import',
                        resolve: { imports: importsResolver },
                        loadComponent: () => import('./catalog/imports/imports').then((c) => c.ImportsPage),
                    },
                    {
                        path: 'catalog/review',
                        resolve: { catalog: catalogResolver, vocabulary: vocabularyResolver },
                        loadComponent: () => import('./catalog/review/review').then((c) => c.ReviewPage),
                    },
                    {
                        path: 'catalog/views',
                        resolve: { views: viewsResolver },
                        loadComponent: () => import('./catalog/views/views').then((c) => c.ViewsPage),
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
