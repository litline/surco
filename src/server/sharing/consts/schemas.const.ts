import { UUID } from '../../crosscutting/common/schemas/id-params.schema';

/** What each operation takes. The same as in `src/openapi/sharing/requests` */
const SDP = { type: 'string', minLength: 1, maxLength: 65_536 };
const COUNT = { type: 'integer', minimum: 0, maximum: 1_000_000 };
/** Nobody listens to more between two reports: it would only be to spoil the numbers */
const BYTES = { type: 'integer', minimum: 0, maximum: 5_000_000_000 };
const closed = (properties: object, required = Object.keys(properties)) => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
});

export const DEVICE_QUERY = closed({ device: UUID });
export const DEVICE_SONGS = closed({ songs: { type: 'array', maxItems: 5000, items: UUID } });
export const SONG_OFFER = closed({ song: UUID, sdp: SDP });
export const SONG_ANSWER = closed({ sdp: SDP }, []);
export const SONG_PRINT = closed({ song: UUID, print: { type: 'string', pattern: '^[0-9a-f]{64}$' } });
export const REPORT = closed({ direct: BYTES, relayed: BYTES, shared: BYTES, tries: COUNT, reached: COUNT });
