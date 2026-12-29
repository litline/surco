/**
 * SQL: its tags have to be written in Vitral. What is in the trash, or is not there anymore, does not wait: nobody is
 * going to write it until it comes back
 */
export const TRACK_WAITS = `tracks.dirty > 0 and arrived_at is not null and files.trashed_at is null
    and missing_at is null`;
