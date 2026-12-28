import { SongOrder } from '../../../package';

/** Everybody sees them: nobody can tell what one person listens to */
const PEOPLE = 'count(distinct user_id) >= 2';
const LATELY = 'day > current_date - 30';
/** Weeks ago. Zero: in the last seven days */
const WEEK = '((current_date - day) / 7)';

/** The songs with something to say, and how much */
const RANKINGS: Partial<Record<SongOrder, string>> = {
    plays: `select file_id, sum(times) as points, count(distinct user_id) as tie from plays
        group by file_id having ${PEOPLE}`,
    month: `select file_id, sum(times) as points, count(distinct user_id) as tie from plays
        where ${LATELY} group by file_id having ${PEOPLE}`,
    popular: `select file_id, count(distinct user_id) as points, sum(times) as tie from plays
        where ${LATELY} group by file_id having ${PEOPLE}`,
    // How many more people than in a normal week of the four before
    rising: `select file_id, now - before / 4.0 as points, now as tie from (
            select file_id, count(distinct user_id) filter (where ${WEEK} = 0) as now,
                count(distinct (user_id, ${WEEK})) filter (where ${WEEK} > 0) as before
            from plays where day > current_date - 35 group by file_id
        ) as weeks where now >= 2 and now > before / 4.0`,
    favorites: `select file_id, count(*) as points, max(added_at) as tie from favorites
        group by file_id having ${PEOPLE}`,
};

export const IN_RECORD = 'published_at desc, albums.id, disc, track nulls last, tracks.title, file_id';
export const RANKED = `points desc, tie desc, ${IN_RECORD}`;

/** Nothing when it is only an order. `plays` was one before there were rankings, and without a limit it has every song */
export const rankingOf = (order: SongOrder, limit = 0) => (order === 'plays' && !limit ? undefined : RANKINGS[order]);
