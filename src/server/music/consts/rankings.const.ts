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

/** What was listened to, once for each artist. Whoever shows them looks at what can be seen: here it would be for each play */
export const PLAYED = `plays join tracks using (file_id), unnest(tracks.artists) as artist`;
/** The same with artists. Whoever listens to all the songs of one is only one person. `$1`: how many */
export const ARTIST_RANKINGS = {
    popular: `select artist as id from ${PLAYED} where ${LATELY} and tracks.published and not withdrawn
        group by artist having ${PEOPLE} order by count(distinct user_id) desc, sum(times) desc, artist limit $1`,
    rising: `select id from (
            select artist as id, count(distinct user_id) filter (where ${WEEK} = 0) as now,
                count(distinct (user_id, ${WEEK})) filter (where ${WEEK} > 0) as before
            from ${PLAYED} where day > current_date - 35 and tracks.published and not withdrawn group by artist
        ) as weeks where now >= 2 and now > before / 4.0 order by now - before / 4.0 desc, now desc, id limit $1`,
};
/** Of an artist, `$1`. Nothing when it is only one person */
export const LISTENERS = `select case when ${PEOPLE} then count(distinct user_id)::int end as listeners
    from plays where ${LATELY} and file_id in (select file_id from tracks where artists @> array[$1::uuid])`;
/** The songs of `tracks` that more people have listened to, at any time */
export const MOST_HEARD = `select file_id, count(distinct user_id) as points, sum(times) as tie
    from plays where file_id in (select file_id from tracks) group by file_id having ${PEOPLE}`;

export const IN_RECORD = 'published_at desc, albums.id, disc, track nulls last, tracks.title, file_id';
export const RANKED = `points desc, tie desc, ${IN_RECORD}`;

/** Nothing when it is only an order. `plays` was one before there were rankings, and without a limit it has every song */
export const rankingOf = (order: SongOrder, limit = 0) => (order === 'plays' && !limit ? undefined : RANKINGS[order]);
