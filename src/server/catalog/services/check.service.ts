import type { VitralFile } from '@litline/vitral';
import { inject, injectable } from 'inversify';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IInventory, IVitralService, VitralTokens } from '../../vitral';

import { CatalogTokens } from '../catalog.tokens';
import { IS_LINKED } from '../functions/artist-names.function';
import { OWN_TAGS } from '../functions/track-tags.function';
import { lastWeeks } from '../functions/week-of.function';
import { ICheckService, ISyncService } from '../interfaces/services.interface';

/** The same as in the trash of Vitral */
const TRASH_DAYS = 30;
const WEEKS = 9;

interface IFileRow {
    id: string;
    album: string | null;
    state: 'arrived' | 'arriving' | 'missing' | 'trashed';
    written: number[];
}

@injectable()
export class CheckService implements ICheckService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: IVitralService,
        @inject(CatalogTokens.ISyncService) private readonly sync: Pick<ISyncService, 'retry'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {}

    public async compare() {
        // Before asking Vitral: what begins meanwhile is not here, and nobody looks for it
        const rows = await this.database.query<IFileRow>(
            `select files.id, coalesce(tracks.album_id, albums.id) as album, tag_ids as written,
                case when files.trashed_at is not null then 'trashed' when missing_at is not null then 'missing'
                    when arrived_at is null then 'arriving' else 'arrived' end as state
             from files left join tracks on tracks.file_id = files.id
             left join covers on covers.file_id = files.id
             left join albums on albums.cover_id = covers.id`,
        );
        const inventory = await this.vitral.inventory();
        const known = new Set(rows.map(({ id }) => id));
        const fresh = [...inventory.files.values()].filter(({ id }) => !known.has(id));
        let mended = 0;

        for (const row of rows) {
            mended += (await this.mend(row, inventory)) ? 1 : 0;
        }

        for (const file of fresh) {
            await this.adopt(file);
        }

        if (mended || fresh.length) {
            this.loggerService.info('Surco and Vitral were not equal', { mended, found: fresh.length });
        }

        await this.sync.retry();
    }

    public async clean() {
        await this.database.transaction(async (transaction) => {
            const old = `trashed_at < now() - make_interval(days => ${TRASH_DAYS})`;

            // Vitral deletes its files by itself. Their songs go away with them
            await transaction.query(`delete from files where ${old}`);
            await transaction.query(`delete from albums where state = 'trashed' and ${old}`);
        });

        await this.cleanCovers();
        await this.cleanArtists();
        await this.cleanTags();
    }

    /** Whether it was not as it had to be */
    private async mend({ id, album, state, written }: IFileRow, { files, trash, uploads }: IInventory) {
        const file = files.get(id);
        const set = (change: string, ...params: unknown[]) =>
            this.database.query(`update files set ${change} where id = $1`, [id, ...params]);

        if (file) {
            if (state === 'arrived' && this.isAsWritten(file, written)) {
                return false;
            }

            // It arrived without us hearing about it, it has come back, or somebody has changed its tags
            await set(
                `arrived_at = coalesce(arrived_at, now()), missing_at = null, trashed_at = null, tag_ids = $2,
                    metadata = $3::jsonb`,
                file.tagIds,
                JSON.stringify(file.metadata),
            );
            await this.rewrite(id, album, file.tagIds);

            return true;
        }

        if (trash.has(id)) {
            await (state === 'trashed' ? undefined : set('trashed_at = now(), missing_at = null'));

            return state !== 'trashed';
        }

        // Vitral has emptied its trash, or has forgotten an upload that nobody wants
        if (state === 'trashed' || (state === 'arriving' && !uploads.has(id) && !album)) {
            await this.database.query('delete from files where id = $1', [id]);

            return true;
        }

        if (state === 'missing' || uploads.has(id)) {
            return false;
        }

        await set('missing_at = now()');

        if (state === 'arriving') {
            // It was going to be published when it was whole, and it is not going to be
            await this.database.query(
                `update albums set next_state = null where id = $1 and next_state = 'published' and state <> 'published'`,
                [album],
            );
        }

        await this.database.query('update tracks set published = false where file_id = $1', [id]);

        return true;
    }

    private isAsWritten({ tagIds }: VitralFile, written: number[]) {
        return tagIds.length === written.length && tagIds.every((tag) => written.includes(tag));
    }

    /** Its record is written again. If listeners had to see it, they will */
    private async rewrite(id: string, album: string | null, tagIds: number[]) {
        const [published] = await this.vitral.tags(['published']);

        await this.database.query(
            `with song as (
                update tracks set dirty = dirty + 1, published = $2 where file_id = $1 returning album_id
             ), cover as (update covers set dirty = dirty + 1 where file_id = $1)
             update albums set next_state = 'published'
             where id = (select album_id from song) and state = 'published' and next_state is null and not $2`,
            [id, tagIds.includes(published)],
        );
        await this.database.query('update albums set dirty = dirty + 1, next_attempt_at = now() where id = $1', [album]);
    }

    /** It is only in Vitral. Whoever keeps the catalogue will say what it is */
    private async adopt({ id, name, path, size, type, modifiedAt, createdAt, metadata, tagIds }: VitralFile) {
        await this.database.query(
            `insert into files (id, kind, name, path, size, modified_at, media_type, metadata, tag_ids, created_at,
                arrived_at)
             values ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9, $10, $10) on conflict (id) do nothing`,
            [
                id,
                type.startsWith('image/') ? 'image' : 'audio',
                name,
                path,
                size,
                modifiedAt ?? null,
                type,
                JSON.stringify(metadata),
                tagIds,
                createdAt,
            ],
        );
    }

    /** The ones that were changed for another one */
    private async cleanCovers() {
        const unused = `not exists (select from albums where cover_id = covers.id)
            and not exists (select from artists where photo_id = covers.id)
            and not exists (select from views where cover_id = covers.id)`;
        const rows = await this.database.query<{ file: string }>(
            `select file_id as file from covers join files on files.id = file_id
             where ${unused} and arrived_at is not null and trashed_at is null`,
        );
        const files = rows.map(({ file }) => file);

        await this.vitral.trash(files);
        await this.database.query('update files set trashed_at = now() where id = any($1::uuid[])', [files]);
        await this.database.query(`delete from covers where ${unused}`);
    }

    private async cleanArtists() {
        const artists = await this.database.query<{ id: string; folder: string | null }>(
            `select id, folder_id as folder from artists
             where not exists (select from albums where artist_id = artists.id)
                -- The folder of who became another one still has the records that are not written yet
                and not exists (select from albums where dirty > 0)
                and not exists (select from tracks where artists @> array[artists.id])
                and not ${IS_LINKED}`,
        );

        for (const { id, folder } of artists) {
            if (folder) {
                await this.vitral.deleteFolder(folder);
            }

            await this.database.query('delete from artists where id = $1', [id]);
        }
    }

    private async cleanTags() {
        const recent = new Set(lastWeeks(new Date(), WEEKS));
        const old = [...(await this.vitral.tagsLike('week:'))].filter(([, name]) => !recent.has(name));
        const unused = [...(await this.vitral.unusedTags())].filter(([, name]) => OWN_TAGS.test(name));

        for (const [id] of [...old, ...unused]) {
            if (await this.vitral.deleteTag(id)) {
                await this.database.query(
                    'update files set tag_ids = array_remove(tag_ids, $1::int) where tag_ids @> array[$1::int]',
                    [id],
                );
            }
        }
    }
}
