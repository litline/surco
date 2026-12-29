import { inject, injectable } from 'inversify';

import { TRACK_WAITS } from '../../catalog/consts/track-waits.const';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IMetricsService, MetricsTokens } from '../../crosscutting/metrics';
import { SEEN_TRACKS, TRACK_SEEN } from '../../music/consts/seen.const';
import { IDeviceService, SharingTokens } from '../../sharing';

import { IStateService } from '../interfaces/state.service.interface';

const RECORDS = ['draft', 'published', 'withdrawn', 'trashed'] as const;

@injectable()
export class StateService implements IStateService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(MetricsTokens.IMetricsService) private readonly metrics: Pick<IMetricsService, 'set'>,
        @inject(SharingTokens.IDeviceService) private readonly devices: Pick<IDeviceService, 'now'>,
    ) {}

    public async look() {
        const { metrics } = this;
        const [[songs], records, [{ pending }], [artists], [people], [sent]] = await Promise.all([
            this.one<'genre' | 'songs' | 'year'>(
                `select count(*)::int as songs, count(*) filter (where genres = '{}')::int as genre,
                    count(*) filter (where year is null)::int as year
                 from ${SEEN_TRACKS} where ${TRACK_SEEN}`,
            ),
            this.database.query<{ state: string; records: number }>(
                'select state, count(*)::int as records from albums group by state',
            ),
            this.one<'pending'>(
                `select count(*)::int as pending from albums where dirty > 0 or next_state is not null or exists (
                    select from tracks join files on files.id = file_id
                    where album_id = albums.id and ${TRACK_WAITS}
                 )`,
            ),
            this.one<'known' | 'unknown' | 'waiting'>(
                `select count(mbid)::int as known, count(*) filter (where asked_at is null)::int as waiting,
                    count(*) filter (where asked_at is not null and mbid is null)::int as unknown
                 from (select distinct unnest(tracks.artists) as id from ${SEEN_TRACKS} where ${TRACK_SEEN}) as playing
                 left join artist_links on artist_id = playing.id`,
            ),
            this.one<'day' | 'month' | 'week'>(
                `select count(distinct user_id) filter (where day = current_date)::int as day,
                    count(distinct user_id) filter (where day > current_date - 7)::int as week,
                    count(distinct user_id)::int as month
                 from plays where day > current_date - 30`,
            ),
            this.one<'devices' | 'relay' | 'server'>(
                `select coalesce(sum(direct), 0)::float as server, coalesce(sum(relayed), 0)::float as relay,
                    coalesce(sum(shared), 0)::float as devices from sharing`,
            ),
        ]);
        const found = new Map(records.map((one) => [one.state, one.records]));

        metrics.set('songs', {}, songs.songs);
        metrics.set('unlabelled', { lacks: 'genre' }, songs.genre);
        metrics.set('unlabelled', { lacks: 'year' }, songs.year);
        // Also the ones that there are not: what was there before does not stay
        RECORDS.forEach((state) => metrics.set('records', { state }, found.get(state) ?? 0));
        metrics.set('pending', {}, pending);
        (['known', 'unknown', 'waiting'] as const).forEach((state) => metrics.set('artists', { state }, artists[state]));
        metrics.set('listeners', { days: '1' }, people.day);
        metrics.set('listeners', { days: '7' }, people.week);
        metrics.set('listeners', { days: '30' }, people.month);
        (['server', 'relay', 'devices'] as const).forEach((by) => metrics.set('sent', { by }, sent[by]));
        metrics.set('devices', {}, this.devices.now().devices);
    }

    private one<T extends string>(sql: string) {
        return this.database.query<Record<T, number>>(sql);
    }
}
