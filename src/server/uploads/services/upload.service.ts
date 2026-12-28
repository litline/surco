import type { VitralFile } from '@litline/vitral';
import { inject, injectable } from 'inversify';

import { KnownFile, UploadCreate, UploadsKnown } from '../../../package';

import { CatalogTokens, ISyncService } from '../../catalog';
import { HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { IUploadService } from '../interfaces/upload.service.interface';

const AUDIO = /\.(aac|aif|aiff|alac|flac|m4a|m4b|mka|mp3|mp4|oga|ogg|opus|wav|weba|wma)$/i;
const IMAGE = /\.(avif|gif|jpe?g|png|webp)$/i;

/** The record of a file, also when it is its cover */
const ALBUM_OF = `coalesce((select album_id from tracks where file_id = $1),
    (select albums.id from albums join covers on covers.id = cover_id where file_id = $1 limit 1))`;

/** Some browsers do not know what a FLAC is: then, its name says it */
function kindOf(type: string, name: string) {
    if (type.startsWith('audio/') || AUDIO.test(name)) {
        return 'audio';
    }

    if (type.startsWith('image/') || IMAGE.test(name)) {
        return 'image';
    }

    throw new HTTPError(400, 'NOT_MUSIC', 'It is neither a song nor a cover');
}

@injectable()
export class UploadService implements IUploadService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService)
        private readonly vitral: Pick<IVitralService, 'cancelUpload' | 'completeUpload' | 'createUpload'>,
        @inject(CatalogTokens.ISyncService) private readonly sync: Pick<ISyncService, 'run'>,
    ) {}

    public async known(files: UploadsKnown['files']) {
        const rows = await this.database.query<{
            index: number;
            id: string;
            arrived: boolean;
            album: string | null;
            title: string | null;
        }>(
            `select distinct on (index) index::int - 1 as index, files.id, arrived_at is not null as arrived,
                albums.id as album, albums.title
             from unnest($1::text[], $2::text[], $3::bigint[], $4::timestamptz[]) with ordinality
                as wanted (path, name, size, modified_at, index)
             join files on files.size = wanted.size and files.name = wanted.name and files.path = wanted.path
                and files.modified_at = wanted.modified_at
             left join tracks on tracks.file_id = files.id left join covers on covers.file_id = files.id
             left join albums on albums.id = album_id or albums.cover_id = covers.id
             where files.trashed_at is null and missing_at is null
             order by index, arrived_at nulls last`,
            [
                files.map(({ path }) => path),
                files.map(({ name }) => name),
                files.map(({ size }) => size),
                files.map(({ modifiedAt }) => modifiedAt),
            ],
        );

        return rows.map(
            ({ index, id, arrived, album, title }): KnownFile => ({
                index,
                id,
                state: arrived ? 'arrived' : 'arriving',
                ...(album && { album: { id: album, title: title! } }),
            }),
        );
    }

    public async create(userId: string, { name, path = '', size, type = '', modifiedAt, metadata = {} }: UploadCreate) {
        const kind = kindOf(type, name);
        const upload = await this.vitral.createUpload(userId, { name, path, size, type, modifiedAt, metadata });

        // Before the first byte: whatever happens later, it is known that it exists
        await this.database.query(
            `insert into files (id, user_id, kind, name, path, size, modified_at, media_type, metadata)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)
             on conflict (id) do update set user_id = excluded.user_id, missing_at = null`,
            [upload.id, userId, kind, name, path, size, modifiedAt ?? null, type, JSON.stringify(metadata)],
        );

        return upload;
    }

    public async complete(id: string) {
        await this.find(id);

        const { tagIds }: VitralFile = await this.vitral.completeUpload(id);
        const [row] = await this.database.query<{ album: string | null }>(
            `update files set arrived_at = coalesce(arrived_at, now()), tag_ids = $2 where id = $1
             returning ${ALBUM_OF} as album`,
            [id, tagIds],
        );

        // Its record may have been written while it arrived
        if (row?.album) {
            await this.sync.run(row.album);
        }
    }

    public async cancel(id: string) {
        const { arrived, album } = await this.find(id);

        // Its place now is the catalogue, and it is deleted from there
        if (!arrived) {
            await this.vitral.cancelUpload(id);
            await this.database.query('delete from files where id = $1', [id]);
        }

        // It may have been the only one that was left
        if (!arrived && album) {
            await this.sync.run(album);
        }
    }

    private async find(id: string) {
        const [row] = await this.database.query<{ arrived: boolean; album: string | null }>(
            `select arrived_at is not null as arrived, ${ALBUM_OF} as album from files where id = $1`,
            [id],
        );

        if (!row) {
            throw notFound('Upload');
        }

        return row;
    }
}
