import { inject, injectable } from 'inversify';

import { AlbumDetail, AlbumType, Track } from '../../../package';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { IMusicService } from '../interfaces/music.service.interface';

/** What is being hidden is already hidden here, although Vitral does not have it yet */
const SEEN = `state = 'published' and coalesce(next_state, 'published') = 'published' and albums.folder_id is not null`;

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
            `select file_id as id, tracks.title, disc, track, year, genres,
                (metadata->>'duration')::float as duration,
                (select json_agg(json_build_object('id', artists.id, 'name', artists.name) order by position)
                    from unnest(tracks.artists) with ordinality as playing (id, position)
                    join artists on artists.id = playing.id) as artists
             from tracks join files on files.id = file_id
             where album_id = $1 and file_id = any($2::uuid[]) and tracks.published and not withdrawn
                and trashed_at is null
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
             where id = $1 and ($2 or exists (select from albums where cover_id = covers.id and ${SEEN}))`,
            [id, hidden],
        );

        if (!row) {
            throw notFound('Cover');
        }

        return Buffer.from(row.image);
    }

    private find(condition: string, params: unknown[]) {
        return this.database.query<IAlbumRow>(
            `select albums.id, title, json_build_object('id', artists.id, 'name', name) as artist, type, released,
                cover_id as "coverId", albums.folder_id as folder, published_at as "publishedAt", license, credits
             from albums join artists on artists.id = artist_id
             where ${SEEN} and ${condition}
             order by published_at desc, albums.id`,
            params,
        );
    }
}
