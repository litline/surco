import { inject, injectable } from 'inversify';

import { AlbumDetail, AlbumType, Track, View } from '../../../package';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { ALBUM_SEEN, SEEN_TRACKS, TRACK_COLUMNS, TRACK_SEEN } from '../consts/seen.const';
import { IMusicService } from '../interfaces/music.service.interface';

/** How many there are in a row of the first screen */
const ROW = 20;

interface IAlbumRow {
    id: string;
    title: string;
    artist: { id: string; name: string };
    type: AlbumType;
    released: string | null;
    coverId: string | null;
    folder: string;
    publishedAt: Date;
    license: string | null;
    credits: string | null;
}

@injectable()
export class MusicService implements IMusicService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: Pick<IVitralService, 'counts' | 'filesIn'>,
    ) {}

    public async home(userId: string) {
        const [albums, views, plays] = await Promise.all([
            this.albums(),
            this.views(),
            this.database.query<{ id: string }>(
                `select album_id as id from plays join tracks using (file_id) where user_id = $1
                 group by album_id order by max(last_at) desc limit $2`,
                [userId, ROW],
            ),
        ]);
        const byId = new Map(albums.map((album) => [album.id, album]));

        return { views, recent: plays.flatMap(({ id }) => byId.get(id) ?? []), latest: albums.slice(0, ROW) };
    }

    public async albums() {
        const [rows, counts] = await Promise.all([this.find('true', []), this.vitral.counts()]);

        return rows.flatMap(({ folder, license: _license, credits: _credits, publishedAt, ...album }) => {
            const tracks = counts.get(folder);

            // The folder only has what is published: an empty one is nothing to listen to
            return tracks ? [withoutNulls({ ...album, tracks, publishedAt: publishedAt.toISOString() })] : [];
        });
    }

    public async album(id: string): Promise<AlbumDetail> {
        const [row] = await this.find('albums.id = $1', [id]);

        if (!row) {
            throw notFound('Record');
        }

        const { folder, publishedAt, ...album } = row;
        const songs = await this.database.query<Track>(
            `select ${TRACK_COLUMNS} from ${SEEN_TRACKS}
             where album_id = $1 and file_id = any($2::uuid[]) and ${TRACK_SEEN}
             order by disc, track nulls last, tracks.title, file_id`,
            [id, await this.vitral.filesIn(folder)],
        );

        if (!songs.length) {
            throw notFound('Record');
        }

        return withoutNulls({
            ...album,
            tracks: songs.length,
            publishedAt: publishedAt.toISOString(),
            songs: songs.map((song) => withoutNulls(song)),
        });
    }

    public async cover(id: string, size: 'large' | 'small', hidden: boolean) {
        const [row] = await this.database.query<{ image: Uint8Array }>(
            `select ${size === 'small' ? 'small' : 'large'} as image from covers
             where id = $1 and ($2 or exists (select from albums where cover_id = covers.id and ${ALBUM_SEEN})
                or exists (select from artists where photo_id = covers.id)
                or exists (select from views where cover_id = covers.id))`,
            [id, hidden],
        );

        if (!row) {
            throw notFound('Cover');
        }

        return Buffer.from(row.image);
    }

    private async views(): Promise<View[]> {
        const [rows, counts] = await Promise.all([
            this.database.query<{ id: string; name: string; text: string; coverId: string | null; folder: string }>(
                'select id, name, text, cover_id as "coverId", folder_id as folder from views order by position, id',
            ),
            this.vitral.counts(),
        ]);

        return rows.flatMap(({ folder, text, ...view }) => {
            const tracks = counts.get(folder);

            return tracks ? [withoutNulls({ ...view, text: text || null, tracks })] : [];
        });
    }

    private find(condition: string, params: unknown[]) {
        return this.database.query<IAlbumRow>(
            `select albums.id, title, json_build_object('id', artists.id, 'name', name) as artist, type, released,
                cover_id as "coverId", albums.folder_id as folder, published_at as "publishedAt", license, credits
             from albums join artists on artists.id = artist_id
             where ${ALBUM_SEEN} and ${condition}
             order by published_at desc, albums.id`,
            params,
        );
    }
}
