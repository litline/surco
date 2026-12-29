import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { Import, Imports, ImportUpdate } from '../../../package';

import { readLink } from '../../../music/read-link.function';

import { CatalogTokens } from '../../catalog';
import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { IAlbumService } from '../../catalog/interfaces/services.interface';
import { HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IImportService } from '../interfaces/import.service.interface';

/** Who does it says something every minute: after these, it is not there anymore */
const SILENCE = 10;
/** One that leaves its worker dead each time does not stop the others */
const TRIES = 3;
const SHOWN = 200;
/** When somebody asked for work, in `settings` */
const WORKER = 'imports.worker';

type Row = Omit<Import, 'createdAt'> & { createdAt: Date };

const COLUMNS = `imports.id, url, kind, imports.state, imports.title, done, total, imports.error,
    (select name from users where users.id = user_id) as by, imports.created_at as "createdAt",
    coalesce((select json_agg(json_build_object('id', albums.id, 'title', albums.title, 'state', albums.state)
        order by albums.created_at) from albums where albums.id = any(imports.albums) and albums.state <> 'trashed'), '[]') as albums`;

const toImport = ({ createdAt, ...row }: Row): Import => withoutNulls({ ...row, createdAt: createdAt.toISOString() });

@injectable()
export class ImportService implements IImportService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CatalogTokens.IAlbumService) private readonly albums: Pick<IAlbumService, 'setCover'>,
    ) {}

    public async all(): Promise<Imports> {
        const [rows, [worker]] = await Promise.all([
            this.database.query<Row>(
                `select ${COLUMNS} from imports
                 order by array_position(array['working', 'waiting'], state),
                    case when state = 'waiting' then created_at end, created_at desc limit ${SHOWN}`,
            ),
            this.database.query<{ value: string }>('select value from settings where key = $1', [WORKER]),
        ]);

        return { imports: rows.map(toImport), ...(worker && { workerAt: worker.value }) };
    }

    public async add(userId: string, urls: string[]) {
        const links = urls.map((url) => {
            const link = readLink(url.trim());

            if (!link) {
                throw new HTTPError(400, 'NOT_YOUTUBE', `It is not a video nor a list of YouTube: ${url}`);
            }

            return link;
        });
        let added = 0;

        // One after another: they are done in the order in which they were written
        for (const { url, kind } of links) {
            const rows = await this.database.query(
                `insert into imports (id, url, kind, user_id, created_at) values ($1, $2, $3, $4, clock_timestamp())
                 on conflict (url) do nothing returning id`,
                [randomUUID(), url, kind, userId],
            );

            added += rows.length;
        }

        return added;
    }

    public async retry(id: string) {
        await this.one(
            `update imports set state = 'waiting', error = null, attempts = 0, done = null
             where id = $1 and state = 'failed' returning id`,
            [id],
        );
    }

    public async delete(id: string) {
        await this.one('delete from imports where id = $1 returning id', [id]);
    }

    public async next() {
        await this.database.query(
            'insert into settings (key, value) values ($1, $2) on conflict (key) do update set value = excluded.value',
            [WORKER, new Date().toISOString()],
        );
        await this.database.query(
            `update imports set state = 'failed', error = 'UNKNOWN'
             where state = 'working' and attempts >= $1 and seen_at < now() - make_interval(mins => $2)`,
            [TRIES, SILENCE],
        );

        const [row] = await this.database.query<Row>(
            `update imports set state = 'working', attempts = attempts + 1, seen_at = now(), error = null
             where id = (
                select id from imports
                where state = 'waiting' or (state = 'working' and seen_at < now() - make_interval(mins => $1))
                order by created_at limit 1 for update skip locked
             ) returning ${COLUMNS}`,
            [SILENCE],
        );

        return row && toImport(row);
    }

    public async update(userId: string, id: string, { title, done, total, state, error, album }: ImportUpdate) {
        // It may be the end of one that failed: why is only written then
        await this.one(
            `update imports set seen_at = now(), title = coalesce($2, title), done = coalesce($3, done),
                total = coalesce($4, total), state = coalesce($5, state), error = $6
             where id = $1 and state = 'working' returning id`,
            [id, title ?? null, done ?? null, total ?? null, state ?? null, state === 'failed' ? (error ?? 'UNKNOWN') : null],
        );

        if (album) {
            // A key only reaches what it has just made, and nobody has touched
            const { cover } = await this.one<{ cover: string | null }>(
                `select cover_id as cover from albums where id = $1 and created_by = $2 and state = 'draft'`,
                [album.id, userId],
                'Record',
            );

            await this.database.query(
                'update imports set albums = array_append(albums, $2) where id = $1 and not albums @> array[$2]::uuid[]',
                [id, album.id],
            );

            if (!cover && album.small && album.large) {
                await this.albums.setCover(userId, album.id, { small: album.small, large: album.large });
            }
        }

        if (state) {
            // It worked until now, although it does not ask for another one yet
            await this.database.query('update settings set value = $2 where key = $1', [WORKER, new Date().toISOString()]);
        }
    }

    private async one<T extends object>(sql: string, params: unknown[], what = 'Link'): Promise<T> {
        const [row] = await this.database.query<T>(sql, params);

        if (!row) {
            throw notFound(what);
        }

        return row;
    }
}
