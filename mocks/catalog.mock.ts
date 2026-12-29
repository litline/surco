import { AlbumCreate, TrackWrite } from '../src/package';
import { AlbumService } from '../src/server/catalog/services/album.service';
import { ArtistNamesService } from '../src/server/catalog/services/artist-names.service';
import { ArtistTagService } from '../src/server/catalog/services/artist-tag.service';
import { CatalogService } from '../src/server/catalog/services/catalog.service';
import { CheckService } from '../src/server/catalog/services/check.service';
import { FileService } from '../src/server/catalog/services/file.service';
import { SyncService } from '../src/server/catalog/services/sync.service';
import { ViewService } from '../src/server/catalog/services/view.service';
import { IDatabase } from '../src/server/crosscutting/database/interfaces';
import { ListService } from '../src/server/lists/services/list.service';
import { ArtistService } from '../src/server/music/services/artist.service';
import { HabitService } from '../src/server/music/services/habit.service';
import { ListenService } from '../src/server/music/services/listen.service';
import { MusicService } from '../src/server/music/services/music.service';
import { SongService } from '../src/server/music/services/song.service';
import { DeviceService } from '../src/server/sharing/services/device.service';
import { SharingService } from '../src/server/sharing/services/sharing.service';
import { TasteService } from '../src/server/taste/services/taste.service';
import { ExploreService } from '../src/server/taste/services/explore.service';
import { UploadService } from '../src/server/uploads/services/upload.service';

import { ADA } from './database.mock';
import { getLoggerService } from './logger-service.mock';
import { getMetrics } from './metrics.mock';
import { getVitral } from './vitral.mock';

const TABLES = 'activity, albums, artist_likes, artist_links, artist_names, artists, covers, favorites, files, former_artists, imports, memberships, playlist_tracks, playlists, plays, prints, sharing, tracks, upload_keys, views';

/** Everything that Surco does with the music, over a database of the test and a Vitral in memory */
export async function getSurco(database: IDatabase) {
    await database.query(`truncate ${TABLES}`);

    const vitral = getVitral();
    const logger = getLoggerService();
    const metrics = getMetrics();
    const tags = new ArtistTagService(database, vitral.service);
    const sync = new SyncService(database, vitral.service, logger, tags);
    const albums = new AlbumService(database, sync);
    const uploads = new UploadService(database, vitral.service, sync);
    const taste = new TasteService(database, metrics);
    const habits = new HabitService(database, taste);
    // It has its own test: here everything is asked again
    const memory = { of: <T>(_name: string, ask: () => Promise<T>) => ask() };
    const music = new MusicService(database, vitral.service, habits, memory);
    const artists = new ArtistService(database, music, memory, taste);
    const songs = new SongService(database, vitral.service, music, artists, memory, tags);
    const explore = new ExploreService(taste, habits, music, artists, songs);
    const devices = new DeviceService();
    /** Who keeps the catalogue */
    const curators = new Set<string>();
    const access = { permissions: async (id: string) => new Set(curators.has(id) ? (['catalog:manage'] as const) : []) };
    const sharing = new SharingService(database, access, devices);

    /** A file, by its name. It arrives unless it is said */
    const upload = async (name: string, arrives = true) => {
        const path = 'Music';
        const { id } = await uploads.create(ADA, {
            name,
            path,
            size: name.length,
            modifiedAt: '2026-12-01T10:00:00.000Z',
            metadata: { title: name, duration: 60 },
        });

        if (arrives) {
            await uploads.complete(id);
        }

        return id;
    };
    const song = (id: string, title: string, changes: Partial<TrackWrite> = {}): TrackWrite => ({
        id,
        title,
        artists: ['Triana'],
        disc: 1,
        genres: [],
        moods: [],
        tags: [],
        ...changes,
    });
    /** A record with one song for each title */
    const record = async (titles: string[], changes: Partial<AlbumCreate> = {}) => {
        const songs: TrackWrite[] = [];

        for (const [index, title] of titles.entries()) {
            const id = await upload(`${changes.title ?? 'El patio'} ${title}.flac`);
            songs.push(song(id, title, { track: index + 1, ...(changes.artist && { artists: [changes.artist] }) }));
        }

        const id = await albums.create(ADA, { title: 'El patio', artist: 'Triana', type: 'album', songs, ...changes });

        return { id, songs, ids: songs.map((one) => one.id) };
    };

    const views = new ViewService(database, vitral.service, tags);

    return {
        albums,
        artists,
        catalog: new CatalogService(database, vitral.service),
        check: new CheckService(database, vitral.service, sync, logger),
        curators,
        devices,
        explore,
        habits,
        files: new FileService(database, vitral.service, sync),
        lists: new ListService(database, songs),
        logger,
        metrics,
        listen: new ListenService(database, vitral.service, sharing, devices, metrics),
        music,
        record,
        sharing,
        song,
        songs,
        sync,
        tags,
        taste,
        upload,
        uploads,
        names: new ArtistNamesService(database, sync, views, logger),
        views,
        vitral,
    };
}
