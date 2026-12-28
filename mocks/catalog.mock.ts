import { AlbumCreate, TrackWrite } from '../src/package';
import { AlbumService } from '../src/server/catalog/services/album.service';
import { CatalogService } from '../src/server/catalog/services/catalog.service';
import { CheckService } from '../src/server/catalog/services/check.service';
import { FileService } from '../src/server/catalog/services/file.service';
import { SyncService } from '../src/server/catalog/services/sync.service';
import { IDatabase } from '../src/server/crosscutting/database/interfaces';
import { MusicService } from '../src/server/music/services/music.service';
import { UploadService } from '../src/server/uploads/services/upload.service';

import { ADA } from './database.mock';
import { getLoggerService } from './logger-service.mock';
import { getVitral } from './vitral.mock';

const TABLES = 'activity, albums, artists, covers, files, tracks';

/** Everything that Surco does with the music, over a database of the test and a Vitral in memory */
export async function getSurco(database: IDatabase) {
    await database.query(`truncate ${TABLES}`);

    const vitral = getVitral();
    const logger = getLoggerService();
    const sync = new SyncService(database, vitral.service, logger);
    const albums = new AlbumService(database, sync);
    const uploads = new UploadService(database, vitral.service, sync);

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

    return {
        albums,
        catalog: new CatalogService(database),
        check: new CheckService(database, vitral.service, sync, logger),
        files: new FileService(database, vitral.service, sync),
        logger,
        music: new MusicService(database, vitral.service),
        record,
        song,
        sync,
        upload,
        uploads,
        vitral,
    };
}
