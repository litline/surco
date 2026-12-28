import { inject, injectable } from 'inversify';

import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { SEEN_TRACKS, TRACK_SEEN } from '../consts/seen.const';
import { IListenService } from '../interfaces/music.service.interface';

@injectable()
export class ListenService implements IListenService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: Pick<IVitralService, 'download' | 'tags'>,
    ) {}

    public async download(userId: string, id: string) {
        await this.check(id);

        const [{ tagIds, ...download }, [published]] = await Promise.all([
            this.vitral.download(userId, id),
            this.vitral.tags(['published']),
        ]);

        // Both have to say it
        if (!tagIds.includes(published)) {
            throw notFound('Song');
        }

        return download;
    }

    public async play(userId: string, id: string) {
        await this.check(id);
        await this.database.query(
            `insert into plays (user_id, file_id) values ($1, $2)
             on conflict (user_id, file_id, day) do update set times = plays.times + 1, last_at = now()`,
            [userId, id],
        );
    }

    private async check(id: string) {
        const [song] = await this.database.query(`select from ${SEEN_TRACKS} where file_id = $1 and ${TRACK_SEEN}`, [id]);

        if (!song) {
            throw notFound('Song');
        }
    }
}
