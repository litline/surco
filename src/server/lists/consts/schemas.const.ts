import { FILTER } from '../../catalog/consts/schemas.const';
import { UUID } from '../../crosscutting/common/schemas/id-params.schema';

/** What each operation takes. The same as in `src/openapi/lists/requests` */
const LIST = {
    name: { type: 'string', minLength: 1, maxLength: 100 },
    filter: FILTER,
    order: { type: 'string', enum: ['published', 'released', 'title', 'plays'] },
};
const closed = (properties: object, required: string[]) => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
});

export const LIST_CREATE = closed(LIST, ['name']);

export const LIST_UPDATE = { ...closed(LIST, []), minProperties: 1 };

export const LIST_SONGS = closed({ ids: { type: 'array', minItems: 1, maxItems: 1000, items: UUID } }, ['ids']);

/** Routes with a list and one of its songs */
export const LIST_SONG_PARAMS = { type: 'object', properties: { id: UUID, song: UUID }, required: ['id', 'song'] };
