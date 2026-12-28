import { inject, injectable } from 'inversify';

import { conflict, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { CatalogTokens } from '../catalog.tokens';
import { writeActivity } from '../functions/write-activity.function';
import { IFileService, ISyncService } from '../interfaces/services.interface';

interface IFileRow {
    name: string;
    album: string | null;
    state: string | null;
    trashed: boolean;
}

@injectable()
export class FileService implements IFileService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService)
        private readonly vitral: Pick<IVitralService, 'restore' | 'trash'>,
        @inject(CatalogTokens.ISyncService) private readonly sync: Pick<ISyncService, 'hide' | 'run'>,
    ) {}

    /** At once, or it fails: Vitral is asked first, and the nightly check mends what is left halfway */
    public async trash(userId: string, id: string) {
        const { name, album, trashed } = await this.find(id);

        if (trashed) {
            return;
        }

        if (album) {
            // Whoever takes it out of there finds it hidden
            await this.sync.hide([id]);
        }

        await this.vitral.trash([id]);
        await this.database.transaction(async (transaction) => {
            await transaction.query('update files set trashed_at = now() where id = $1', [id]);
            await writeActivity(transaction, userId, 'trashed', name);
        });
    }

    public async restore(userId: string, id: string) {
        const { name, album, state, trashed } = await this.find(id);

        if (!trashed) {
            return;
        }

        if (state === 'trashed') {
            throw conflict('IN_TRASH', 'Its record is in the trash');
        }

        await this.vitral.restore([id]);
        await this.database.transaction(async (transaction) => {
            await transaction.query('update files set trashed_at = null where id = $1', [id]);
            await transaction.query('update tracks set dirty = dirty + 1 where file_id = $1', [id]);
            await writeActivity(transaction, userId, 'restored', name);
        });

        if (album) {
            await this.sync.run(album);
        }
    }

    private async find(id: string) {
        const [row] = await this.database.query<IFileRow>(
            `select coalesce(tracks.title, files.name) as name, album_id as album, state,
                files.trashed_at is not null as trashed
             from files left join tracks on file_id = files.id left join albums on albums.id = album_id
             where files.id = $1 and arrived_at is not null and missing_at is null`,
            [id],
        );

        if (!row) {
            throw notFound('File');
        }

        return row;
    }
}
