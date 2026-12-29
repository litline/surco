import { UUID } from '../../crosscutting/common/schemas/id-params.schema';

/** What each operation takes. The same as in `src/openapi/catalog/requests` */
const NAME = { type: 'string', minLength: 1, maxLength: 200 };
const RELEASED = { type: 'string', pattern: '^\\d{4}(-\\d{2}(-\\d{2})?)?$' };
const LICENSE = { type: 'string', maxLength: 500 };
const CREDITS = { type: 'string', maxLength: 4000 };
const NOTE = { type: 'string', maxLength: 2000 };
const WORDS = { type: 'array', maxItems: 20, items: { type: 'string', minLength: 1, maxLength: 50 } };
const closed = <T extends object>(properties: T, required: string[]) => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
});

const DETAIL = { type: 'string', minLength: 1, maxLength: 60, pattern: '\\S' };
/** By its name, by its id, or one more with a name that others already have */
const ARTIST = {
    oneOf: [NAME, closed({ id: UUID, unsure: { type: 'boolean' } }, ['id']), closed({ name: NAME, detail: DETAIL }, ['name', 'detail'])],
};

const SONGS = {
    type: 'array',
    minItems: 1,
    maxItems: 1000,
    items: closed(
        {
            id: UUID,
            title: { type: 'string', minLength: 1, maxLength: 500 },
            artists: { type: 'array', minItems: 1, maxItems: 30, items: ARTIST },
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
/** `Kami aka Kiki Sound` */
const ALIASES = { type: 'array', maxItems: 50, items: closed({ artist: ARTIST, other: ARTIST }, ['artist', 'other']) };
const ALBUM = {
    title: NAME,
    artist: ARTIST,
    type: { type: 'string', enum: ['album', 'ep', 'single', 'compilation'] },
    songs: SONGS,
    aliases: ALIASES,
};
const nullable = <T extends object>(schema: T) => ({ ...schema, nullable: true });

export const ALBUM_CREATE = closed(
    { ...ALBUM, released: RELEASED, license: LICENSE, credits: CREDITS, note: NOTE, albumId: UUID },
    ['title', 'artist', 'type', 'songs'],
);

export const ALBUM_UPDATE = {
    ...closed(
        {
            ...{ ...ALBUM, released: nullable(RELEASED), license: nullable(LICENSE) },
            ...{ credits: nullable(CREDITS), note: nullable(NOTE) },
        },
        [],
    ),
    minProperties: 1,
};

/** A record that may not be in the catalogue yet */
export const EDITION = closed(
    {
        title: NAME,
        artist: NAME,
        songs: {
            ...SONGS,
            items: closed(
                {
                    ...{ title: SONGS.items.properties.title, disc: SONGS.items.properties.disc },
                    ...{ track: SONGS.items.properties.track, duration: { type: 'number', minimum: 0 } },
                },
                ['title', 'disc'],
            ),
        },
    },
    ['title', 'artist', 'songs'],
);

export const ALBUM_STATE = closed(
    { state: { type: 'string', enum: ['published', 'withdrawn', 'trashed', 'restored'] } },
    ['state'],
);

const IMAGE = { type: 'string', maxLength: 700_000, pattern: '^[A-Za-z0-9+/]+={0,2}$' };

export const COVER = closed({ small: IMAGE, large: IMAGE, fileId: UUID }, ['small', 'large']);

export const PHOTO = closed({ small: IMAGE, large: IMAGE }, ['small', 'large']);

const NAMES = { type: 'array', maxItems: 50, items: NAME };
const ARTISTS = { type: 'array', maxItems: 50, items: ARTIST };

export const ARTIST_NAMES = closed(
    {
        ...{ names: NAMES, also: ARTISTS, groups: ARTISTS, members: ARTISTS },
        ...{ join: { type: 'boolean' }, detail: { type: 'string', maxLength: 60 } },
    },
    ['names', 'also', 'groups', 'members'],
);

export const ARTIST_SPLIT = closed(
    { to: ARTIST, albums: { type: 'array', minItems: 1, maxItems: 1000, items: UUID } },
    ['to', 'albums'],
);

export const HOMONYMS = closed(
    {
        records: {
            type: 'array',
            minItems: 1,
            maxItems: 50,
            items: closed(
                {
                    artistId: UUID,
                    songs: { type: 'array', minItems: 1, maxItems: 5, items: { type: 'string', minLength: 1, maxLength: 500 } },
                },
                ['artistId', 'songs'],
            ),
        },
    },
    ['records'],
);

export const TRACK_STATE = closed({ withdrawn: { type: 'boolean' } }, ['withdrawn']);

export const FILTER = closed(
    {
        artists: { type: 'array', maxItems: 10, items: UUID },
        everyName: { type: 'boolean' },
        types: { type: 'array', maxItems: 4, items: ALBUM.type },
        genres: WORDS,
        decades: {
            type: 'array',
            maxItems: 20,
            items: { type: 'integer', minimum: 1000, maximum: 2990, multipleOf: 10 },
        },
        moods: WORDS,
        tags: WORDS,
        without: WORDS,
    },
    [],
);
/** The same as in `src/openapi/music/models/song-order.model.json` */
export const ORDER = {
    type: 'string',
    enum: ['published', 'released', 'title', 'plays', 'month', 'popular', 'rising', 'favorites'],
};

const VIEW = {
    name: { type: 'string', minLength: 1, maxLength: 100 },
    text: { type: 'string', maxLength: 500 },
    filter: FILTER,
    order: ORDER,
    limit: { type: 'integer', minimum: 0, maximum: 500 },
};

export const VIEW_CREATE = closed(VIEW, ['name', 'filter']);

export const VIEW_UPDATE = { ...closed(VIEW, []), minProperties: 1 };

export const VIEWS_ORDER = closed({ ids: { type: 'array', maxItems: 200, items: UUID } }, ['ids']);
