import { UUID } from '../../crosscutting/common/schemas/id-params.schema';

/** What each operation takes. The same as in `src/openapi/imports/requests` */
const COUNT = { type: 'integer', minimum: 0, maximum: 1000 };
const IMAGE = { type: 'string', maxLength: 700_000, pattern: '^[A-Za-z0-9+/]+={0,2}$' };

export const IMPORT_CREATE = {
    type: 'object',
    properties: {
        urls: { type: 'array', minItems: 1, maxItems: 50, items: { type: 'string', minLength: 1, maxLength: 500 } },
    },
    required: ['urls'],
    additionalProperties: false,
};

export const IMPORT_UPDATE = {
    type: 'object',
    properties: {
        title: { type: 'string', minLength: 1, maxLength: 500 },
        done: COUNT,
        total: COUNT,
        state: { type: 'string', enum: ['done', 'failed'] },
        error: { type: 'string', enum: ['UNAVAILABLE', 'BLOCKED', 'SIGN_IN', 'TOO_LONG', 'NOT_SENT', 'UNKNOWN'] },
        album: {
            type: 'object',
            properties: { id: UUID, small: IMAGE, large: IMAGE },
            required: ['id'],
            additionalProperties: false,
        },
    },
    additionalProperties: false,
};
