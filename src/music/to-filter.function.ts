import { SongFilter } from '../package';

const LISTS = ['artists', 'types', 'genres', 'moods', 'tags', 'without'] as const;

/** From the address, where one thing alone is not a list */
export function toFilter(query: Record<string, unknown>): SongFilter {
    const list = (name: string) => (query[name] === undefined ? [] : [query[name]].flat()) as string[];
    const words = LISTS.flatMap((name) => (list(name).length ? [[name, [...new Set(list(name))]]] : []));
    const decades = [...new Set(list('decades').map(Number))];

    return {
        ...Object.fromEntries(words),
        ...(decades.length && { decades }),
        // Without anybody it does not say anything
        ...(`${query['everyName']}` === 'true' && list('artists').length && { everyName: true }),
    };
}
