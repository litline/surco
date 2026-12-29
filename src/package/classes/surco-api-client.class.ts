import createClient, { type Client } from 'openapi-fetch';

import { paths } from '../../openapi/specification';

import { ISurcoApiClientOptions } from '../interfaces/surco-api-client-options.interface';
import { Access } from '../types/access.type';
import { Album } from '../types/album.type';
import { AlbumCreate } from '../types/album-create.type';
import { AlbumDetail } from '../types/album-detail.type';
import { AlbumOrder } from '../types/album-order.type';
import { AlbumUpdate } from '../types/album-update.type';
import { ArtistDetail } from '../types/artist-detail.type';
import { ArtistHighlights } from '../types/artist-highlights.type';
import { ArtistNames } from '../types/artist-names.type';
import { ArtistNamesUpdate } from '../types/artist-names-update.type';
import { ArtistPage } from '../types/artist-page.type';
import { ArtistSplit } from '../types/artist-split.type';
import { ArtistSummary } from '../types/artist-summary.type';
import { Catalog } from '../types/catalog.type';
import { CatalogAlbumDetail } from '../types/catalog-album-detail.type';
import { CatalogView } from '../types/catalog-view.type';
import { ConnectionSettings } from '../types/connection-settings.type';
import { CoverWrite } from '../types/cover-write.type';
import { Edition } from '../types/edition.type';
import { EditionQuery } from '../types/edition-query.type';
import { Explore } from '../types/explore.type';
import { Filters } from '../types/filters.type';
import { SongPage } from '../types/song-page.type';
import { Habit } from '../types/habit.type';
import { HealthCheck } from '../types/health-check.type';
import { Home } from '../types/home.type';
import { Homonyms } from '../types/homonyms.type';
import { HomonymsQuery } from '../types/homonyms-query.type';
import { Import } from '../types/import.type';
import { ImportUpdate } from '../types/import-update.type';
import { Imports } from '../types/imports.type';
import { Installer } from '../types/installer.type';
import { KnownFile } from '../types/known-file.type';
import { List } from '../types/list.type';
import { ListCreate } from '../types/list-create.type';
import { ListDetail } from '../types/list-detail.type';
import { ListUpdate } from '../types/list-update.type';
import { Me } from '../types/me.type';
import { Mine } from '../types/mine.type';
import { NodeAccess } from '../types/node-access.type';
import { PhotoWrite } from '../types/photo-write.type';
import { Play } from '../types/play.type';
import { SearchResults } from '../types/search-results.type';
import { Sharing } from '../types/sharing.type';
import { SharingReport } from '../types/sharing-report.type';
import { SongFilter } from '../types/song-filter.type';
import { SongOrder } from '../types/song-order.type';
import { Song } from '../types/song.type';
import { Songs } from '../types/songs.type';
import { Suggestion } from '../types/suggestion.type';
import { TrackDownload } from '../types/track-download.type';
import { Upload } from '../types/upload.type';
import { UploadCreate } from '../types/upload-create.type';
import { UploadKey } from '../types/upload-key.type';
import { UploadKeyCreated } from '../types/upload-key-created.type';
import { UploadsKnown } from '../types/uploads-known.type';
import { ViewCreate } from '../types/view-create.type';
import { ViewDetail } from '../types/view-detail.type';
import { ViewUpdate } from '../types/view-update.type';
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

    constructor(baseUrl: string, { cookie, key }: ISurcoApiClientOptions = {}) {
        this.client = createClient<paths>({
            baseUrl,
            credentials: 'include',
            headers: {
                ...(cookie && { cookie }),
                // As its own pages: browsers say it by themselves, and nobody else is listened to
                ...(key && { authorization: `Bearer ${key}`, origin: new URL(baseUrl).origin }),
            },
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

    /** The first screen */
    public home(): Promise<Home> {
        return this.answer(this.client.GET('/api/home'));
    }

    /** Where to find something new. Its lists are in `mine.habit` */
    public explore(): Promise<Explore> {
        return this.answer(this.client.GET('/api/explore'));
    }

    public readonly artists = {
        /** By name. Without a page, all of them, which can be thousands */
        list: (page: ArtistPage = {}): Promise<ArtistSummary[]> =>
            this.answer(this.client.GET('/api/artists', { params: { query: page } })),
        /** Some to begin with: what is listened to, and what is new */
        highlights: (): Promise<ArtistHighlights> => this.answer(this.client.GET('/api/artists/highlights')),
        get: (id: string): Promise<ArtistDetail> =>
            this.answer(this.client.GET('/api/artists/{id}', { params: { path: { id } } })),
    };

    public readonly songs = {
        /** The ones that meet a filter, 500 at most. With a page, only some of them, and how many there are */
        list: (filter: SongFilter, order?: SongOrder, page: SongPage = {}): Promise<Songs> =>
            this.answer(this.client.GET('/api/songs', { params: { query: { ...filter, order, ...page } } })),
        /** Without the artists, which can be thousands, it is always small */
        filters: (artists = true): Promise<Filters> =>
            this.answer(this.client.GET('/api/filters', { params: { query: artists ? {} : { artists } } })),
        /** Artists to filter by: the first ones that have what is written, or the ones with these ids */
        artists: (query: { q?: string; ids?: string[] }): Promise<Filters['artists']> =>
            this.answer(this.client.GET('/api/filters/artists', { params: { query } })),
        view: (id: string): Promise<ViewDetail> =>
            this.answer(this.client.GET('/api/views/{id}', { params: { path: { id } } })),
        /** The ones that go with this one, 50 at most */
        similar: (id: string): Promise<Songs> =>
            this.answer(this.client.GET('/api/songs/{id}/similar', { params: { path: { id } } })),
        /** The ones that can still be listened to, 1000 at most. For who keeps them */
        available: (ids: string[]): Promise<Song[]> =>
            this.answer(this.client.POST('/api/songs/available', { body: { ids } })),
        /** Permission to ask the transfer service for its parts, for some minutes */
        download: (id: string): Promise<TrackDownload> =>
            this.answer(this.client.GET('/api/tracks/{id}/download', { params: { path: { id } } })),
        /** It has been listened to */
        play: (id: string, body?: Play): Promise<void> =>
            this.answer(this.client.POST('/api/tracks/{id}/plays', { params: { path: { id } }, body })),
    };

    /** Favourites and lists of who asks. Nobody else sees them */
    public readonly mine = {
        /** Without the songs of the lists */
        get: (): Promise<Mine> => this.answer(this.client.GET('/api/mine')),
        favorites: (): Promise<Songs> => this.answer(this.client.GET('/api/mine/favorites')),
        /** What comes from what this person listens to */
        habit: (habit: Habit): Promise<Songs> =>
            this.answer(this.client.GET('/api/mine/habits/{habit}', { params: { path: { habit } } })),
        setFavorite: (id: string, favorite: boolean): Promise<void> => {
            const options = { params: { path: { id } } };

            return this.answer(
                favorite
                    ? this.client.PUT('/api/mine/favorites/{id}', options)
                    : this.client.DELETE('/api/mine/favorites/{id}', options),
            );
        },
        list: (id: string): Promise<ListDetail> =>
            this.answer(this.client.GET('/api/mine/lists/{id}', { params: { path: { id } } })),
        /** With a filter it fills by itself */
        create: (body: ListCreate): Promise<List> => this.answer(this.client.POST('/api/mine/lists', { body })),
        update: (id: string, body: ListUpdate): Promise<List> =>
            this.answer(this.client.PATCH('/api/mine/lists/{id}', { params: { path: { id } }, body })),
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/mine/lists/{id}', { params: { path: { id } } })),
        /** At the end, 1000 at most. Says how many were not there */
        add: (id: string, ids: string[]): Promise<{ added: number }> =>
            this.answer(this.client.POST('/api/mine/lists/{id}/songs', { params: { path: { id } }, body: { ids } })),
        remove: (id: string, song: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/mine/lists/{id}/songs/{song}', { params: { path: { id, song } } })),
        /** All of them, as they will be */
        sort: (id: string, ids: string[]): Promise<void> =>
            this.answer(this.client.PUT('/api/mine/lists/{id}/songs', { params: { path: { id } }, body: { ids } })),
    };

    /** Artists, records and songs with all these words */
    public search(q: string): Promise<SearchResults> {
        return this.answer(this.client.GET('/api/search', { params: { query: { q } } }));
    }

    /** Needs the permission `members`. It is changed in Bia */
    public access(): Promise<Access> {
        return this.answer(this.client.GET('/api/access'));
    }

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
        /** What is said outside of it, when somebody has it. It changes nothing */
        edition: (album: EditionQuery): Promise<{ edition?: Edition }> =>
            this.answer(this.client.POST('/api/catalog/edition', { body: album })),
        suggestion: (id: string): Promise<{ suggestion?: Suggestion }> =>
            this.answer(this.client.GET('/api/catalog/albums/{id}/suggestion', { params: { path: { id } } })),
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
        artist: (id: string): Promise<ArtistNames> =>
            this.answer(this.client.GET('/api/catalog/artists/{id}', { params: { path: { id } } })),
        /** All of it, as it will be */
        setNames: (id: string, body: ArtistNamesUpdate): Promise<ArtistNames> =>
            this.answer(this.client.PUT('/api/catalog/artists/{id}', { params: { path: { id } }, body })),
        /** Some of its records were of another one with the same name. Returns who has them now */
        split: (id: string, body: ArtistSplit): Promise<ArtistNames> =>
            this.answer(this.client.POST('/api/catalog/artists/{id}/split', { params: { path: { id } }, body })),
        /** Which of these records seem to be of another artist with the same name */
        homonyms: (records: HomonymsQuery['records']): Promise<Homonyms> =>
            this.answer(this.client.POST('/api/catalog/homonyms', { body: { records } })),
        setPhoto: (artistId: string, body: PhotoWrite): Promise<{ photoId: string }> =>
            this.answer(
                this.client.PUT('/api/catalog/artists/{id}/photo', { params: { path: { id: artistId } }, body }),
            ),
    };

    /** The ones of the first screen. Needs the permission `catalog:manage` */
    public readonly views = {
        list: (): Promise<CatalogView[]> => this.answer(this.client.GET('/api/catalog/views')),
        create: (body: ViewCreate): Promise<CatalogView> =>
            this.answer(this.client.POST('/api/catalog/views', { body })),
        update: (id: string, body: ViewUpdate): Promise<CatalogView> =>
            this.answer(this.client.PATCH('/api/catalog/views/{id}', { params: { path: { id } }, body })),
        setCover: (id: string, body: PhotoWrite): Promise<CatalogView> =>
            this.answer(this.client.PUT('/api/catalog/views/{id}/cover', { params: { path: { id } }, body })),
        /** All of them, as they will be */
        order: (ids: string[]): Promise<void> =>
            this.answer(this.client.PUT('/api/catalog/views/order', { body: { ids } })),
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/catalog/views/{id}', { params: { path: { id } } })),
    };

    /** Needs the permission `catalog:manage`, and `uploads:manage` when they are songs */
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

    /** To upload from a program. Each one only sees its own */
    public readonly keys = {
        list: (): Promise<UploadKey[]> => this.answer(this.client.GET('/api/keys')),
        create: (name: string): Promise<UploadKeyCreated> => this.answer(this.client.POST('/api/keys', { body: { name } })),
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/keys/{id}', { params: { path: { id } } })),
    };

    /** Links of YouTube that end in drafts. Needs the permission `uploads:manage` */
    public readonly imports = {
        list: (): Promise<Imports> => this.answer(this.client.GET('/api/imports')),
        /** 50 at most. Says how many were not there */
        add: (urls: string[]): Promise<{ added: number }> =>
            this.answer(this.client.POST('/api/imports', { body: { urls } })),
        retry: (id: string): Promise<void> =>
            this.answer(this.client.POST('/api/imports/{id}/retry', { params: { path: { id } } })),
        /** Its drafts stay */
        delete: (id: string): Promise<void> =>
            this.answer(this.client.DELETE('/api/imports/{id}', { params: { path: { id } } })),
        /** For who brings the music: takes the next one, if there is one */
        next: (): Promise<{ import?: Import }> => this.answer(this.client.POST('/api/imports/next')),
        /** How it goes */
        update: (id: string, body: ImportUpdate): Promise<void> =>
            this.answer(this.client.PATCH('/api/imports/{id}', { params: { path: { id } }, body })),
    };

    public readonly connections = {
        settings: (): Promise<ConnectionSettings> => this.answer(this.client.GET('/api/connections')),
        /** Gives an offer of WebRTC and takes the answer */
        connect: (sdp: string): Promise<{ sdp: string }> =>
            this.answer(this.client.POST('/api/connections', { body: { sdp } })),
        /** For the app, with QUIC: where the transfer service is, and the permission of this device */
        node: (endpoint: string): Promise<NodeAccess> =>
            this.answer(this.client.POST('/api/connections/node', { body: { endpoint } })),
    };

    /** Songs that a device gives another. `GET /api/sharing/events` is for an `EventSource` */
    public readonly sharing = {
        /** Needs the permission `members` */
        stats: (): Promise<Sharing> => this.answer(this.client.GET('/api/sharing')),
        /** What this device has, once its events are open */
        setSongs: (id: string, songs: string[]): Promise<void> =>
            this.answer(this.client.PUT('/api/sharing/devices/{id}', { params: { path: { id } }, body: { songs } })),
        /** Gives an offer of WebRTC, and takes the answer of a device that has the song */
        connect: (song: string, sdp: string): Promise<{ sdp: string; near: boolean }> =>
            this.answer(this.client.POST('/api/sharing/offers', { body: { song, sdp } })),
        /** Without `sdp`, this device can not now */
        answer: (id: string, sdp?: string): Promise<void> =>
            this.answer(this.client.POST('/api/sharing/offers/{id}/answer', { params: { path: { id } }, body: { sdp } })),
        savePrint: (song: string, print: string): Promise<void> =>
            this.answer(this.client.POST('/api/sharing/prints', { body: { song, print } })),
        /** It ends although the page is closed */
        report: (body: SharingReport): Promise<void> =>
            this.answer(this.client.POST('/api/sharing/reports', { body, keepalive: true })),
    };

    /** The last installer of the app for each system. For anybody */
    public installers(): Promise<Installer[]> {
        return this.answer(this.client.GET('/api/installers'));
    }

    private async answer<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
        const { data, error, response } = await call;

        if (!response.ok) {
            const { code, reason } = (error || {}) as { code?: string; reason?: string };

            throw new SurcoApiError(response.status, reason, code);
        }

        return data as T;
    }
}
