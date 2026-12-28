import { inject, injectable } from 'inversify';

import { SharingDay, SharingReport } from '../../../package';

import { AccessTokens, IAccessService } from '../../access';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { SEEN_TRACKS, TRACK_SEEN } from '../../music/consts/seen.const';

import { IDeviceService, ISharingService } from '../interfaces/sharing.service.interface';
import { SharingTokens } from '../sharing.tokens';

/** People that have to say the same of a song, when none of them keeps the catalogue */
const AGREE = 2;
const DAYS = 30;

@injectable()
export class SharingService implements ISharingService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(SharingTokens.IDeviceService) private readonly deviceService: Pick<IDeviceService, 'now'>,
    ) {}

    public async print(song: string) {
        const [found] = await this.database.query<{ print: string }>(
            `select print from prints where file_id = $1 group by print
             having bool_or(trusted) or count(*) >= ${AGREE} order by bool_or(trusted) desc, count(*) desc limit 1`,
            [song],
        );

        return found?.print;
    }

    public async savePrint(user: string, song: string, print: string) {
        await this.check(song);
        const permissions = await this.accessService.permissions(user);

        await this.database.query(
            `insert into prints (file_id, user_id, print, trusted) values ($1, $2, $3, $4)
             on conflict (file_id, user_id) do update set print = excluded.print, trusted = excluded.trusted`,
            [song, user, print, permissions.has('catalog:manage')],
        );
    }

    public async check(song: string) {
        const [found] = await this.database.query(`select from ${SEEN_TRACKS} where file_id = $1 and ${TRACK_SEEN}`, [
            song,
        ]);

        if (!found) {
            throw notFound('Song');
        }
    }

    public async report({ direct, relayed, shared, tries, reached }: SharingReport) {
        await this.database.query(
            `insert into sharing (direct, relayed, shared, tries, reached) values ($1, $2, $3, $4, $5)
             on conflict (day) do update set direct = sharing.direct + excluded.direct,
                relayed = sharing.relayed + excluded.relayed, shared = sharing.shared + excluded.shared,
                tries = sharing.tries + excluded.tries, reached = sharing.reached + excluded.reached`,
            [direct, relayed, shared, tries, reached],
        );
    }

    public async stats() {
        const [days, [{ songs }]] = await Promise.all([
            // Also the ones in which nobody listened to anything
            this.database.query<SharingDay>(
                `select to_char(date, 'YYYY-MM-DD') as day, coalesce(direct, 0) as direct,
                    coalesce(relayed, 0) as relayed, coalesce(shared, 0) as shared, coalesce(tries, 0) as tries,
                    coalesce(reached, 0) as reached
                 from generate_series(current_date - ${DAYS - 1}, current_date, interval '1 day') as date
                 left join sharing on sharing.day = date::date order by date`,
            ),
            this.database.query<{ songs: number }>(`select count(*) as songs from ${SEEN_TRACKS} where ${TRACK_SEEN}`),
        ]);

        return { now: this.deviceService.now(), songs, days };
    }
}
