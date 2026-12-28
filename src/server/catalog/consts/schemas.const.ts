/** What each operation takes. The same as in `src/openapi/catalog/requests` */
const UUID = { type: 'string', pattern: '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$' };
const NAME = { type: 'string', minLength: 1, maxLength: 200 };
const RELEASED = { type: 'string', pattern: '^\\d{4}(-\\d{2}(-\\d{2})?)?$' };
const LICENSE = { type: 'string', maxLength: 500 };
const CREDITS = { type: 'string', maxLength: 4000 };
const WORDS = { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 50 } };
const closed = (properties: object, required: string[]) => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
});

const SONGS = {
    type: 'array',
    minItems: 1,
    maxItems: 1000,
    items: closed(
        {
            id: UUID,
            title: { type: 'string', minLength: 1, maxLength: 500 },
            artists: { type: 'array', minItems: 1, maxItems: 30, items: NAME },
            disc: { type: 'integer', minimum: 1, maximum: 99 },
            track: { type: 'integer', minimum: 1, maximum: 999 },
            year: { type: 'integer', minimum: 1000, maximum: 2999 },
            genres: WORDS,
            moods: WORDS,
            tags: WORDS,
        },
        ['id', 'title', 'artists', 'disc', 'genres', 'moods', 'tags'],
    ),
};
const ALBUM = {
    title: NAME,
    artist: NAME,
    type: { type: 'string', enum: ['album', 'ep', 'single', 'compilation'] },
    songs: SONGS,
};
const nullable = <T extends object>(schema: T) => ({ ...schema, nullable: true });

export const ALBUM_CREATE = closed(
    { ...ALBUM, released: RELEASED, license: LICENSE, credits: CREDITS, albumId: UUID },
    ['title', 'artist', 'type', 'songs'],
);

export const ALBUM_UPDATE = {
    ...closed(
        { ...ALBUM, released: nullable(RELEASED), license: nullable(LICENSE), credits: nullable(CREDITS) },
        [],
    ),
    minProperties: 1,
};

export const ALBUM_STATE = closed(
    { state: { type: 'string', enum: ['published', 'withdrawn', 'trashed', 'restored'] } },
    ['state'],
);

const IMAGE = { type: 'string', maxLength: 700_000, pattern: '^[A-Za-z0-9+/]+={0,2}$' };

export const COVER = closed({ small: IMAGE, large: IMAGE, fileId: UUID }, ['small', 'large']);

export const TRACK_STATE = closed({ withdrawn: { type: 'boolean' } }, ['withdrawn']);
