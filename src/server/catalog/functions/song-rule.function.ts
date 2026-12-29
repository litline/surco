import { SongFilter } from '../../../package';

import { IRule } from '../../vitral';

import { artistTag, INamed } from './track-tags.function';

/** Nothing that is not published can be in any of them */
export const PUBLISHED = [['kind:audio'], ['published']];

/**
 * What a filter means for Vitral. Each artist, with the names that count as it, is a circle with everything it plays and
 * every record of its own: with several, what they share. Of the rest, with one of each kind is enough
 */
export function songRule(filter: SongFilter, artists: INamed[][]): IRule {
    const { types = [], genres = [], decades = [], moods = [], tags = [], without = [] } = filter;
    const some = [
        types.map((type) => `type:${type}`),
        genres.map((genre) => `genre:${genre}`),
        decades.map((decade) => `decade:${decade}`),
        moods.map((mood) => `mood:${mood}`),
        tags.map((tag) => `tag:${tag}`),
    ];

    return {
        all: [
            ...PUBLISHED,
            ...artists.map((names) => names.flatMap((name) => [artistTag('album-artist', name), artistTag('artist', name)])),
            ...some.filter((names) => names.length),
        ],
        none: without.map((tag) => `tag:${tag}`),
    };
}
