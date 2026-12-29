import { PlaySource } from '../../../package';

import { ORDER } from '../../catalog/consts/schemas.const';
import { UUID } from '../../crosscutting/common/schemas/id-params.schema';

const WORD = { type: 'string', minLength: 1, maxLength: 50 };
/** In an address, one thing alone is not a list */
const some = (item: object, maxItems = 20) => ({ anyOf: [item, { type: 'array', maxItems, items: item }] });

export const SONGS_QUERY = {
    type: 'object',
    properties: {
        artists: some(UUID, 10),
        everyName: { type: 'string', enum: ['true', 'false'] },
        types: some({ type: 'string', enum: ['album', 'ep', 'single', 'compilation'] }),
        genres: some(WORD),
        decades: some({ type: 'string', pattern: '^[12]\\d\\d0$' }),
        moods: some(WORD),
        tags: some(WORD),
        without: some(WORD),
        order: ORDER,
        // They arrive as text: from 1 to 500
        limit: { type: 'string', pattern: '^([1-9]\\d?|[1-4]\\d\\d|500)$' },
        offset: { type: 'string', pattern: '^\\d{1,3}$' },
    },
    additionalProperties: false,
};

export const ARTISTS_QUERY = {
    type: 'object',
    properties: {
        // From 1 to 100
        limit: { type: 'string', pattern: '^([1-9]\\d?|100)$' },
        after: UUID,
    },
    additionalProperties: false,
};

export const FILTERS_QUERY = {
    type: 'object',
    properties: { artists: { type: 'string', enum: ['true', 'false'] } },
    additionalProperties: false,
};

export const FILTER_ARTISTS_QUERY = {
    type: 'object',
    properties: { q: { type: 'string', maxLength: 100 }, ids: some(UUID, 10) },
    additionalProperties: false,
};

export const SONGS_AVAILABLE = {
    type: 'object',
    properties: { ids: { type: 'array', minItems: 1, maxItems: 1000, items: UUID } },
    required: ['ids'],
    additionalProperties: false,
};

const SOURCES: PlaySource[] = [
    ...(['album', 'artist', 'discover', 'explore', 'forgotten', 'list'] as const),
    ...(['mix', 'other', 'repeat', 'search', 'similar', 'view'] as const),
];

/** Without `type`: the apps of before send nothing */
export const PLAY = {
    properties: { from: { enum: SOURCES }, skipped: { type: 'boolean' } },
    additionalProperties: false,
};

export const SEARCH_QUERY = {
    type: 'object',
    properties: { q: { type: 'string', minLength: 1, maxLength: 200 } },
    required: ['q'],
    additionalProperties: false,
};
