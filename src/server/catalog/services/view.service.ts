import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { Artist, CatalogView, PhotoWrite, SongFilter, SongOrder, ViewCreate, ViewUpdate } from '../../../package';

import { conflict, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { viewSizes } from '../../music/functions/view-sizes.function';
import { IVitralService, VitralTokens } from '../../vitral';

import { CatalogTokens } from '../catalog.tokens';
import { PUBLISHED, songRule } from '../functions/song-rule.function';
import { toCover } from '../functions/to-cover.function';
import { wantedArtists } from '../functions/wanted-artists.function';
import { withoutNulls } from '../functions/without-nulls.function';
import { writeActivity } from '../functions/write-activity.function';
import { IArtistTagService, IViewService } from '../interfaces/services.interface';

interface IViewRow {
    id: string;
    name: string;
    text: string;
    filter: SongFilter;
    order: SongOrder;
    /** Zero: all of them */
    limit: number;
    coverId: string | null;
    folder: string;
}

/**
 * The views of the first screen. Each one is a folder inside of "Portada", in Vitral: it fills by itself, and a tag that
 * it needs can not be deleted. Here is what Vitral can not keep: the text, the image and the order
 */
@injectable()
export class ViewService implements IViewService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService)
        private readonly vitral: Pick<IVitralService, 'counts' | 'deleteFolder' | 'filesIn' | 'folder'>,
        @inject(CatalogTokens.IArtistTagService) private readonly artistTags: IArtistTagService,
    ) {}

    public async all(): Promise<CatalogView[]> {
        const rows = await this.find('true');
        const sizes = await viewSizes(this.database, this.vitral, rows);

        return rows.map(({ folder: _folder, text, limit, ...view }) =>
            withoutNulls({ ...view, text: text || null, limit: limit || null, tracks: sizes.get(view.id)! }),
        );
    }

    public async one(id: string) {
        const view = (await this.all()).find((one) => one.id === id);

        if (!view) {
            throw notFound('View');
        }

        return view;
    }

    public async create(userId: string, view: ViewCreate) {
        const { name: written, text = '', filter, order = 'published', limit = 0 } = view;
        const id = randomUUID();
        const name = toName(written);

        await this.checkName(id, name);

        // First there: if it can not be saved here, the next one with this name takes the folder
        const folder = await this.write({ name, filter });

        await this.database.query(
            `insert into views (id, name, text, filter, sort, folder_id, top, position)
             values ($1, $2, $3, $4::jsonb, $5, $6, $7, (select coalesce(max(position), 0) + 1 from views))`,
            [id, name, text.trim(), JSON.stringify(filter), order, folder, limit],
        );
        await writeActivity(this.database, userId, 'created', name);

        return id;
    }

    public async update(userId: string, id: string, changes: ViewUpdate) {
        const [row] = await this.find('id = $1', [id]);

        if (!row) {
            throw notFound('View');
        }

        const view = { ...row, ...changes, name: changes.name === undefined ? row.name : toName(changes.name) };

        await this.checkName(id, view.name);

        const folder = await this.write(view);

        await this.database.query(
            `update views set name = $2, text = $3, filter = $4::jsonb, sort = $5, folder_id = $6, top = $7, dirty = false
             where id = $1`,
            [id, view.name, view.text.trim(), JSON.stringify(view.filter), view.order, folder, view.limit],
        );
        await writeActivity(this.database, userId, 'changed', view.name);
    }

    public async setCover(userId: string, id: string, { small, large }: PhotoWrite) {
        const cover = randomUUID();
        const images = [toCover(small), toCover(large)];
        const [row] = await this.find('id = $1', [id]);

        if (!row) {
            throw notFound('View');
        }

        await this.database.query('insert into covers (id, small, large) values ($1, $2, $3)', [cover, ...images]);
        await this.database.query('update views set cover_id = $2 where id = $1', [id, cover]);
        await writeActivity(this.database, userId, 'changed', row.name);
    }

    public async setPhoto(userId: string, id: string, { small, large }: PhotoWrite) {
        const cover = randomUUID();
        const images = [toCover(small), toCover(large)];
        const [artist] = await this.database.query<Artist>('select id, name from artists where id = $1', [id]);

        if (!artist) {
            throw notFound('Artist');
        }

        await this.database.query('insert into covers (id, small, large) values ($1, $2, $3)', [cover, ...images]);
        await this.database.query('update artists set photo_id = $2 where id = $1', [id, cover]);
        await writeActivity(this.database, userId, 'changed', artist.name);

        return { photoId: cover };
    }

    public async sort(ids: string[]) {
        await this.database.query(
            `update views set position = wanted.position from unnest($1::uuid[]) with ordinality as wanted (id, position)
             where views.id = wanted.id`,
            [ids],
        );
    }

    public async refresh() {
        for (const { id, name, filter, folder } of await this.find('dirty')) {
            // Somebody in it is not there anymore, and neither is what it had
            const known = await wantedArtists(this.database, filter);
            const now = known ? await this.write({ name, filter, folder }) : folder;

            await this.database.query('update views set folder_id = $2, dirty = false where id = $1', [id, now]);
        }
    }

    public async delete(userId: string, id: string) {
        const [row] = await this.find('id = $1', [id]);

        if (!row) {
            throw notFound('View');
        }

        await this.vitral.deleteFolder(row.folder);
        await this.database.query('delete from views where id = $1', [id]);
        await writeActivity(this.database, userId, 'trashed', row.name);
    }

    private find(condition: string, params: unknown[] = []) {
        return this.database.query<IViewRow>(
            `select id, name, text, filter, sort as order, top as "limit", cover_id as "coverId", folder_id as folder
             from views
             where ${condition} order by position, id`,
            params,
        );
    }

    /** Inside of a folder of Vitral there are not two with the same name */
    private async checkName(id: string, name: string) {
        const [other] = await this.database.query('select from views where lower(name) = lower($1) and id <> $2', [
            name,
            id,
        ]);

        if (other) {
            throw conflict('VIEW_EXISTS', 'There is another view with this name');
        }
    }

    private async write({ name, filter, folder }: { name: string; filter: SongFilter; folder?: string }) {
        const artists = await wantedArtists(this.database, filter);

        if (!artists) {
            throw notFound('Artist');
        }

        await this.artistTags.settle();

        const parentId = await this.vitral.folder({ name: 'Portada', rule: { all: PUBLISHED } });

        return this.vitral.folder({ id: folder, name, parentId, rule: songRule(filter, artists) });
    }
}
