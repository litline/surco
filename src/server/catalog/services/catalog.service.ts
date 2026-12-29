import { inject, injectable } from 'inversify';

import {
    AlbumState,
    AlbumType,
    CatalogAlbum,
    CatalogAlbumDetail,
    CatalogTrack,
    LooseFile,
    Vocabulary,
} from '../../../package';

import { findWarnings } from '../../../music/find-warnings.function';

import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { withoutNulls } from '../functions/without-nulls.function';
import { ICatalogService } from '../interfaces/services.interface';

interface IAlbumRow {
    id: string;
    title: string;
    artistId: string;
    artist: string;
    type: AlbumType;
    released: string | null;
    coverId: string | null;
    tracks: number;
    state: AlbumState;
    wanted: AlbumState | null;
    arriving: number;
    unpublished: number;
    missing: number;
    unlabelled: number;
    pending: boolean;
    error: string | null;
    publishedAt: Date | null;
    updatedAt: Date;
    trashedAt: Date | null;
    note: string | null;
    songs: Pick<CatalogTrack, 'disc' | 'duration' | 'title' | 'track' | 'year'>[];
}

/** Of a record in the trash, its songs are the ones that went there with it */
const ALBUMS = `
    select albums.id, albums.title, artist_id as "artistId", name as artist, type, released, cover_id as "coverId",
        state, next_state as wanted, error, published_at as "publishedAt", updated_at as "updatedAt",
        albums.trashed_at as "trashedAt", note, coalesce(sums.songs, '[]') as songs,
        (albums.dirty > 0 or next_state is not null or coalesce(sums.dirty, false)) as pending,
        coalesce(sums.tracks, 0) as tracks, coalesce(sums.arriving, 0) as arriving,
        coalesce(sums.missing, 0) as missing, coalesce(sums.unpublished, 0) as unpublished,
        coalesce(sums.unlabelled, 0) as unlabelled
    from albums join artists on artists.id = artist_id
    left join lateral (
        select count(*)::int as tracks, bool_or(tracks.dirty > 0 and arrived_at is not null) as dirty,
            count(*) filter (where arrived_at is null and missing_at is null)::int as arriving,
            count(*) filter (where missing_at is not null)::int as missing,
            count(*) filter (where genres = '{}' or year is null)::int as unlabelled,
            json_agg(json_build_object('title', tracks.title, 'disc', disc, 'track', track, 'year', year,
                'duration', (metadata->>'duration')::float) order by disc, track nulls last, tracks.title, file_id) as songs,
            count(*) filter (where not tracks.published and not withdrawn and missing_at is null)::int as unpublished
        from tracks join files on files.id = file_id
        where album_id = albums.id and (files.trashed_at is null or files.trashed_at = albums.trashed_at)
    ) as sums on true`;

const FILES = `
    select id, name, path, size, media_type as type, metadata, created_at as "createdAt" from files
    where not exists (select from covers where file_id = files.id)`;

interface IFileRow extends Pick<LooseFile, 'id' | 'name' | 'path' | 'size' | 'type'> {
    metadata: Pick<LooseFile, 'album' | 'artist' | 'duration' | 'title'>;
    createdAt: Date;
}

const toAlbum = ({ artistId, artist, publishedAt, updatedAt, trashedAt, songs, ...row }: IAlbumRow): CatalogAlbum =>
    withoutNulls({
        ...row,
        artist: { id: artistId, name: artist },
        publishedAt: publishedAt?.toISOString(),
        updatedAt: updatedAt.toISOString(),
        trashedAt: trashedAt?.toISOString(),
        warnings: [
            ...(row.coverId ? [] : [{ code: 'cover' as const, what: '' }]),
            ...findWarnings({ type: row.type, songs: songs.map((song) => withoutNulls(song)) }),
        ],
    });

const toLoose = ({ metadata, createdAt, ...row }: IFileRow): LooseFile => {
    const { title, artist, album, duration } = metadata;

    return withoutNulls({ ...row, title, artist, album, duration, createdAt: createdAt.toISOString() });
};

@injectable()
export class CatalogService implements ICatalogService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: Pick<IVitralService, 'quota'>,
    ) {}

    public async all() {
        const [albums, loose, trash, [totals], space] = await Promise.all([
            this.database.query<IAlbumRow>(`${ALBUMS} order by updated_at desc, albums.id`),
            this.database.query<IFileRow>(
                `${FILES} and arrived_at is not null and trashed_at is null and missing_at is null
                    and not exists (select from tracks where file_id = files.id)
                 order by path, name`,
            ),
            this.database.query<IFileRow>(
                `${FILES} and trashed_at is not null and not exists (
                    select from tracks join albums on albums.id = album_id
                    where file_id = files.id and albums.state = 'trashed'
                 ) order by trashed_at desc`,
            ),
            this.database.query<{ unfinished: number; used: number }>(
                `select count(*) filter (where arrived_at is null and kind = 'audio')::int as unfinished,
                    coalesce(sum(size) filter (where arrived_at is not null), 0)::float as used
                 from files where missing_at is null`,
            ),
            this.vitral.quota(),
        ]);

        return {
            albums: albums.map(toAlbum),
            loose: loose.map(toLoose),
            trash: trash.map(toLoose),
            ...totals,
            ...(space && { space }),
        };
    }

    public async album(id: string): Promise<CatalogAlbumDetail> {
        const [row] = await this.database.query<IAlbumRow>(`${ALBUMS} where albums.id = $1`, [id]);

        if (!row) {
            throw notFound('Record');
        }

        const [[more], songs] = await Promise.all([
            this.database.query<{ license: string | null; credits: string | null }>(
                'select license, credits from albums where id = $1',
                [id],
            ),
            this.database.query<CatalogTrack>(
                `select tracks.file_id as id, tracks.title, disc, track, year, genres, moods, tags,
                    files.name as "fileName", size, (metadata->>'duration')::float as duration,
                    (select json_agg(json_build_object('id', artists.id, 'name', artists.name) order by position)
                        from unnest(tracks.artists) with ordinality as playing (id, position)
                        join artists on artists.id = playing.id) as artists,
                    case when missing_at is not null then 'missing' when arrived_at is null then 'arriving'
                        when withdrawn then 'withdrawn' when tracks.published then 'published' else 'draft' end as state
                 from tracks join files on files.id = file_id join albums on albums.id = album_id
                 where album_id = $1 and (files.trashed_at is null or files.trashed_at = albums.trashed_at)
                 order by disc, track nulls last, tracks.title, file_id`,
                [id],
            ),
        ]);

        return withoutNulls({ ...toAlbum(row), ...more, songs: songs.map((song) => withoutNulls(song)) });
    }

    public async vocabulary(): Promise<Omit<Vocabulary, 'suggestions'>> {
        const words = async (sql: string) =>
            (await this.database.query<{ word: string }>(`select distinct ${sql} order by word`)).map(({ word }) => word);
        const [artists, aliases, genres, moods, tags] = await Promise.all([
            // Not the ones that became another one
            words('name as word from artists where key not in (select key from artist_names)'),
            this.database.query<{ name: string; artist: string }>(
                `select artist_names.name, artists.name as artist from artist_names join artists on artists.id = artist_id
                 order by artist_names.search`,
            ),
            words('unnest(genres) as word from tracks'),
            words('unnest(moods) as word from tracks'),
            words('unnest(tags) as word from tracks'),
        ]);

        return { artists, aliases, genres, moods, tags };
    }
}
