import { SongFilter, SongOrder } from '../../../package';

import { IDatabase } from '../../crosscutting/database';
import { IVitralService } from '../../vitral';

import { rankingOf } from '../consts/rankings.const';
import { SEEN_TRACKS, TRACK_SEEN } from '../consts/seen.const';

interface IRankable {
    folder: string;
    filter: SongFilter;
    order: SongOrder;
    limit: number;
}

/** It does not ask for anything */
export const isEverything = (filter: SongFilter) =>
    Object.values(filter).every((words) => (Array.isArray(words) ? !words.length : !words));

/** The songs that a view can have. Nothing: any of them. A ranking of everything does not have to ask Vitral */
export async function filesOf(vitral: Pick<IVitralService, 'filesIn'>, { folder, filter, order, limit }: IRankable) {
    return rankingOf(order, limit) && isEverything(filter) ? null : vitral.filesIn(folder);
}

/** How many songs each view shows */
export async function viewSizes(
    database: IDatabase,
    vitral: Pick<IVitralService, 'counts' | 'filesIn'>,
    views: (IRankable & { id: string })[],
) {
    const counts = await vitral.counts();

    return new Map(
        await Promise.all(
            views.map(async (view): Promise<[string, number]> => {
                const { id, folder, order, limit } = view;
                const ranking = rankingOf(order, limit);
                const all = counts.get(folder) ?? 0;

                if (!ranking) {
                    return [id, limit ? Math.min(limit, all) : all];
                }

                const [{ tracks }] = await database.query<{ tracks: number }>(
                    `select count(*)::int as tracks from (
                        select from ${SEEN_TRACKS} join (${ranking}) as ranking using (file_id)
                        where ($1::uuid[] is null or file_id = any($1::uuid[])) and ${TRACK_SEEN} limit nullif($2::int, 0)
                     ) as shown`,
                    [await filesOf(vitral, view), limit],
                );

                return [id, tracks];
            }),
        ),
    );
}
