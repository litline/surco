import { inject } from '@angular/core';
import { ResolveFn } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { MusicStore } from './music.store';

/** Whoever has not entered sees the door: there is nothing to ask for */
const inside = () => inject(SessionStore).state() === 'ready';

export const albumsResolver: ResolveFn<boolean> = async () => {
    const store = inject(MusicStore);

    if (inside()) {
        await store.loadAlbums();
    }

    return true;
};

export const albumResolver: ResolveFn<boolean> = async ({ params }) => {
    const store = inject(MusicStore);

    if (inside()) {
        await store.loadAlbum(params['id']);
    }

    return true;
};
