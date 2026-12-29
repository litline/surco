import { PlaySource } from '@package';

import { isHabit } from '../../mine/habits.const';

const SCREENS: Record<string, PlaySource> = {
    albums: 'album',
    artists: 'artist',
    explore: 'explore',
    mine: 'list',
    search: 'search',
    views: 'view',
};

/** Where the songs of a list of this person come from */
export const sourceOfList = (id: string): PlaySource =>
    !isHabit(id) ? 'list' : id === 'repeat' || id === 'forgotten' || id === 'discover' ? id : 'mix';

/** What is being looked at when a song is chosen, by its address */
export function sourceOf(url: string): PlaySource {
    const [, screen, id = ''] = url.split(/[?#]/)[0].split('/');

    return screen === 'mine' ? sourceOfList(id) : (SCREENS[screen] ?? 'other');
}
