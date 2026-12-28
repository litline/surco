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
        order: { type: 'string', enum: ['published', 'released', 'title', 'plays'] },
    },
    additionalProperties: false,
};

export const SONGS_AVAILABLE = {
    type: 'object',
    properties: { ids: { type: 'array', minItems: 1, maxItems: 1000, items: UUID } },
    required: ['ids'],
    additionalProperties: false,
};

export const SEARCH_QUERY = {
    type: 'object',
    properties: { q: { type: 'string', minLength: 1, maxLength: 200 } },
    required: ['q'],
    additionalProperties: false,
};
