import { Mock } from 'vitest';

import { CatalogAlbumDetail, Me, SurcoApiClient } from '@package';

type Mocked<T> = { [key in keyof T]: T[key] extends (...args: infer A) => infer R ? Mock<(...args: A) => R> : Mocked<T[key]> };

const no = () => vi.fn().mockRejectedValue(new Error('Not prepared'));

/** Client of the API where every call can be prepared */
export function getApi() {
    return {
        healthCheck: no(),
        me: no(),
        albums: { list: no(), get: no() },
        catalog: {
            get: no(),
            check: no(),
            vocabulary: vi.fn().mockResolvedValue({ artists: [], genres: [], moods: [], tags: [] }),
            create: no(),
            album: no(),
            update: no(),
            setState: no(),
            setCover: no(),
            withdrawTrack: no(),
            deleteFile: no(),
            restoreFile: no(),
        },
        uploads: { known: vi.fn().mockResolvedValue([]), create: no(), complete: no(), cancel: no() },
        connections: { settings: no(), connect: no() },
    } as unknown as Mocked<Pick<SurcoApiClient, keyof SurcoApiClient>>;
}

export const ADA_ME: Me = {
    id: 'ada',
    name: 'Ada',
    email: 'ada@example.com',
    permissions: ['use', 'catalog:manage'],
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
    pending: false,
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
