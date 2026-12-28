import createClient, { type Client } from 'openapi-fetch';

import { paths } from '../../openapi/specification';

import { ISurcoApiClientOptions } from '../interfaces/surco-api-client-options.interface';
import { Album } from '../types/album.type';
import { AlbumCreate } from '../types/album-create.type';
import { AlbumDetail } from '../types/album-detail.type';
import { AlbumOrder } from '../types/album-order.type';
import { AlbumUpdate } from '../types/album-update.type';
import { Catalog } from '../types/catalog.type';
import { CatalogAlbumDetail } from '../types/catalog-album-detail.type';
import { ConnectionSettings } from '../types/connection-settings.type';
import { CoverWrite } from '../types/cover-write.type';
import { HealthCheck } from '../types/health-check.type';
import { KnownFile } from '../types/known-file.type';
import { Me } from '../types/me.type';
import { Upload } from '../types/upload.type';
import { UploadCreate } from '../types/upload-create.type';
import { UploadsKnown } from '../types/uploads-known.type';
import { Vocabulary } from '../types/vocabulary.type';

import { SurcoApiError } from './surco-api-error.class';

interface IAnswer<T> {
    data?: T;
    error?: unknown;
    response: Response;
}

/** Client of the API of Surco, for browsers and servers. Each method is an operation of the contract */
export class SurcoApiClient {
    private readonly client: Client<paths>;

    constructor(baseUrl: string, { cookie }: ISurcoApiClientOptions = {}) {
        this.client = createClient<paths>({
            baseUrl,
            credentials: 'include',
            headers: cookie ? { cookie } : {},
        });
    }

    public healthCheck(): Promise<HealthCheck> {
        return this.answer(this.client.GET('/health-check'));
    }

    public me(): Promise<Me> {
        return this.answer(this.client.GET('/api/me'));
    }

    /** What is published */
    public readonly albums = {
        list: (): Promise<Album[]> => this.answer(this.client.GET('/api/albums')),
        get: (id: string): Promise<AlbumDetail> =>
            this.answer(this.client.GET('/api/albums/{id}', { params: { path: { id } } })),
    };

    /** Needs the permission `catalog:manage` */
    public readonly catalog = {
        get: (): Promise<Catalog> => this.answer(this.client.GET('/api/catalog')),
        check: (): Promise<void> => this.answer(this.client.POST('/api/catalog/check')),
        vocabulary: (): Promise<Vocabulary> => this.answer(this.client.GET('/api/catalog/vocabulary')),
        create: (body: AlbumCreate): Promise<CatalogAlbumDetail> =>
            this.answer(this.client.POST('/api/catalog/albums', { body })),
        album: (id: string): Promise<CatalogAlbumDetail> =>
            this.answer(this.client.GET('/api/catalog/albums/{id}', { params: { path: { id } } })),
        update: (id: string, body: AlbumUpdate): Promise<CatalogAlbumDetail> =>
            this.answer(this.client.PATCH('/api/catalog/albums/{id}', { params: { path: { id } }, body })),
        setState: (id: string, state: AlbumOrder): Promise<CatalogAlbumDetail> =>
            this.answer(
                this.client.PUT('/api/catalog/albums/{id}/state', { params: { path: { id } }, body: { state } }),
            ),
        setCover: (id: string, body: CoverWrite): Promise<CatalogAlbumDetail> =>
            this.answer(this.client.PUT('/api/catalog/albums/{id}/cover', { params: { path: { id } }, body })),
        /** One song, although its record is published */
        withdrawTrack: (id: string, withdrawn: boolean): Promise<void> =>
            this.answer(
                this.client.PATCH('/api/catalog/tracks/{id}', { params: { path: { id } }, body: { withdrawn } }),
            ),
        /** To the trash */
        deleteFile: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/catalog/files/{id}', { params: { path: { id } } })),
        restoreFile: (id: string): Promise<void> =>
            this.answer(this.client.POST('/api/catalog/files/{id}/restore', { params: { path: { id } } })),
    };

    /** Needs the permission `catalog:manage` */
    public readonly uploads = {
        /** At most 100 each time */
        known: (files: UploadsKnown['files']): Promise<KnownFile[]> =>
            this.answer(this.client.POST('/api/uploads/known', { body: { files } })),
        create: (body: UploadCreate): Promise<Upload> => this.answer(this.client.POST('/api/uploads', { body })),
        complete: (id: string): Promise<void> =>
            this.answer(this.client.POST('/api/uploads/{id}/complete', { params: { path: { id } } })),
        cancel: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/uploads/{id}', { params: { path: { id } } })),
    };

    public readonly connections = {
        settings: (): Promise<ConnectionSettings> => this.answer(this.client.GET('/api/connections')),
        /** Gives an offer of WebRTC and takes the answer */
        connect: (sdp: string): Promise<{ sdp: string }> =>
            this.answer(this.client.POST('/api/connections', { body: { sdp } })),
    };

    private async answer<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
        const { data, error, response } = await call;

        if (!response.ok) {
            const { code, reason } = (error || {}) as { code?: string; reason?: string };

            throw new SurcoApiError(response.status, reason, code);
        }

        return data as T;
    }
}
