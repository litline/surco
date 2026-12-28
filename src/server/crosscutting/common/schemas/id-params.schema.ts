export const UUID = { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' };

/** Routes with `:id` */
export const ID_PARAMS = {
    type: 'object',
    properties: { id: UUID },
    required: ['id'],
};
