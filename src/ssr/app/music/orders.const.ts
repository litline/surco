import { SongOrder } from '@package';

/** They only have what enough people listen to, or like */
export const RANKINGS: readonly SongOrder[] = ['month', 'popular', 'rising', 'favorites'];

export const ORDERS: readonly SongOrder[] = ['published', 'released', 'title', 'plays', ...RANKINGS];
