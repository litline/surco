import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, CanActivateFn, RedirectCommand, ResolveFn, Router } from '@angular/router';

import { SongOrder } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { toFilter } from '../../../music/to-filter.function';

import { MusicStore } from './music.store';

/** What a screen needs before it is shown */
const before =
    (work: (music: MusicStore, route: ActivatedRouteSnapshot) => Promise<unknown>): ResolveFn<boolean> =>
    async (route) => {
        const music = inject(MusicStore);

        // Whoever has not entered sees the door: there is nothing to ask for
        if (inject(SessionStore).state() === 'ready') {
            await work(music, route);
        }

        return true;
    };

const loadHome = before((music) => music.home.load());

/** What was chosen in the addresses of before, which somebody may have kept, is in another screen */
export const choosing: CanActivateFn = ({ queryParams }) =>
    !Object.keys(queryParams).length || inject(Router).createUrlTree(['/explore/songs'], { queryParams });

/** Without network, the first screen is what plays without it */
export const homeResolver: ResolveFn<boolean> = (route, state) =>
    inject(SessionStore).offline() ? new RedirectCommand(inject(Router).parseUrl('/downloads')) : loadHome(route, state);
export const albumsResolver = before((music) => music.albums.load());
export const albumResolver = before((music, { params }) => music.album.load(params['id']));
export const artistsResolver = before((music) => Promise.all([music.highlights.load(), music.artists.load()]));
export const artistResolver = before((music, { params }) => music.artist.load(params['id']));
export const viewResolver = before((music, { params }) => music.view.load(params['id']));
export const searchResolver = before((music, { queryParams }) => music.found.load(`${queryParams['q'] ?? ''}`.trim()));
export const discoverResolver = before((music) => music.explore.load());
export const exploreResolver = before((music, { queryParams }) => {
    const filter = toFilter(queryParams);

    return Promise.all([
        // They do not change while somebody chooses
        music.filters.data() ? undefined : music.filters.load(),
        music.chosen.load(filter.artists ?? []),
        music.songs.load(filter, queryParams['order'] as SongOrder | undefined),
    ]);
});
