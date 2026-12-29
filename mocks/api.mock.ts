import { Mock } from 'vitest';

import { CatalogAlbumDetail, KnownArtist, Me, Song, SurcoApiClient } from '@package';

import { keyOf } from '../src/music/key-of.function';
import { labelOf } from '../src/music/label-of.function';

type Mocked<T> = { [key in keyof T]: T[key] extends (...args: infer A) => infer R ? Mock<(...args: A) => R> : Mocked<T[key]> };

const no = () => vi.fn().mockRejectedValue(new Error('Not prepared'));

/** Client of the API where every call can be prepared */
export function getApi() {
    return {
        healthCheck: no(),
        me: no(),
        home: no(),
        explore: no(),
        search: no(),
        access: no(),
        artists: {
            ...{ list: no(), get: no() },
            highlights: vi.fn().mockResolvedValue({ yours: [], rising: [], popular: [], fresh: [] }),
        },
        songs: {
            ...{ list: no(), filters: no(), artists: no(), view: no() },
            ...{ similar: no(), available: no(), download: no(), play: no() },
        },
        mine: {
            get: vi.fn().mockResolvedValue({ favorites: [], lists: [] }),
            favorites: no(),
            habit: no(),
            setFavorite: no(),
            list: no(),
            create: no(),
            update: no(),
            delete: no(),
            add: no(),
            remove: no(),
            sort: no(),
        },
        views: { list: no(), create: no(), update: no(), setCover: no(), order: no(), delete: no() },
        albums: { list: no(), get: no() },
        catalog: {
            get: no(),
            check: no(),
            vocabulary: vi
                .fn()
                .mockResolvedValue({ artists: [], aliases: [], people: [], genres: [], moods: [], tags: [], suggestions: false }),
            create: no(),
            album: no(),
            update: no(),
            setState: no(),
            setCover: no(),
            edition: no(),
            suggestion: no(),
            withdrawTrack: no(),
            deleteFile: no(),
            restoreFile: no(),
            setPhoto: no(),
            artist: no(),
            setNames: no(),
            split: no(),
            homonyms: vi.fn().mockResolvedValue({ others: [] }),
        },
        uploads: { known: vi.fn().mockResolvedValue([]), create: no(), complete: no(), cancel: no() },
        keys: { list: vi.fn().mockResolvedValue([]), create: no(), delete: no() },
        imports: {
            ...{ list: vi.fn().mockResolvedValue({ imports: [] }), add: no(), retry: no(), delete: no() },
            ...{ next: no(), update: no() },
        },
        connections: { settings: no(), connect: no(), node: no() },
        sharing: {
            stats: no(),
            setSongs: vi.fn().mockResolvedValue(undefined),
            connect: no(),
            answer: vi.fn().mockResolvedValue(undefined),
            savePrint: vi.fn().mockResolvedValue(undefined),
            report: vi.fn().mockResolvedValue(undefined),
        },
        installers: vi.fn().mockResolvedValue([]),
    } as unknown as Mocked<Pick<SurcoApiClient, keyof SurcoApiClient>>;
}

/** Artists that are already in the catalogue, each one with its own id */
export const getPeople = (...names: (Partial<KnownArtist> & { name: string } | string)[]): KnownArtist[] =>
    names.map((one) => ({
        ...{ id: keyOf(labelOf(typeof one === 'string' ? { name: one } : one)).replace(/[^a-z0-9]+/g, '-'), albums: 1, songs: 1 },
        ...(typeof one === 'string' ? { name: one } : one),
    }));

export const ADA_ME: Me = {
    id: 'ada',
    name: 'Ada',
    email: 'ada@example.com',
    permissions: ['use', 'catalog:manage', 'uploads:manage'],
    authUrl: 'http://bia',
};

export const PATIO: CatalogAlbumDetail = {
    id: 'patio',
    title: 'El patio',
    artist: { id: 'triana', name: 'Triana' },
    type: 'album',
    released: '1975',
    tracks: 2,
    state: 'draft',
    arriving: 0,
    unpublished: 2,
    missing: 0,
    unlabelled: 2,
    undated: 2,
    pending: false,
    unsure: [],
    warnings: [{ code: 'cover', what: '' }],
    updatedAt: '2026-12-01T10:00:00.000Z',
    songs: [
        {
            ...{ id: 'one', title: 'Abre la puerta', artists: [{ id: 'triana', name: 'Triana' }], disc: 1, track: 1 },
            ...{ genres: ['Rock'], moods: [], tags: [], fileName: '01.flac', size: 100, duration: 588, state: 'draft' },
        },
        {
            ...{ id: 'two', title: 'Luminosa mañana', artists: [{ id: 'triana', name: 'Triana' }], disc: 1, track: 2 },
            ...{ genres: ['Rock'], moods: [], tags: [], fileName: '02.flac', size: 100, duration: 243, state: 'draft' },
        },
    ],
};

/** One that can be listened to */
export const getSong = (id: string, changes: Partial<Song> = {}): Song => ({
    id,
    title: `Song ${id}`,
    artists: [{ id: 'triana', name: 'Triana' }],
    album: { id: 'patio', title: 'El patio', coverId: 'cover' },
    disc: 1,
    duration: 100,
    genres: ['Rock'],
    ...changes,
});
