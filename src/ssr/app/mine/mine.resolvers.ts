import { inject } from '@angular/core';
import { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';

import { SessionStore } from '@common/stores/session.store';

import { MusicStore } from '../music/music.store';

import { MineStore } from './mine.store';

/** The hearts and the lists, before any screen */
export const mineResolver: ResolveFn<boolean> = async () => {
    await inject(MineStore).load();

    return true;
};

export const listResolver: ResolveFn<boolean> = async ({ params }: ActivatedRouteSnapshot) => {
    const music = inject(MusicStore);

    if (inject(SessionStore).state() === 'ready') {
        await music.list.load(params['id'] as string);
    }

    return true;
};
