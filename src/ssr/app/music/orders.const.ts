import { SongOrder } from '@package';

export const ORDERS = ['published', 'released', 'title', 'plays'] as const satisfies readonly SongOrder[];
