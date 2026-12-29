/** What is being hidden is already hidden here, although Vitral does not have it yet */
export const ALBUM_SEEN = `albums.state = 'published' and coalesce(albums.next_state, 'published') = 'published'
    and albums.folder_id is not null`;

/** Songs that listeners can see. To play one, Vitral is also asked */
export const SEEN_TRACKS = `tracks join files on files.id = file_id join albums on albums.id = album_id`;
export const TRACK_SEEN = `tracks.published and not withdrawn and files.trashed_at is null and missing_at is null
    and ${ALBUM_SEEN}`;

/** Its artists, one by one: joined, PostgreSQL reads all of them for each song */
export const TRACK_COLUMNS = `file_id as id, tracks.title, disc, track, year, genres,
    (metadata->>'duration')::float as duration,
    (select json_agg(json_build_object('id', id, 'name', name) order by position) filter (where name is not null)
        from (
            select id, position, (select name from artists where artists.id = playing.id) as name
            from unnest(tracks.artists) with ordinality as playing (id, position)
        ) as named) as artists`;
/** With what is needed to show it out of its record */
export const SONG_COLUMNS = `${TRACK_COLUMNS},
    json_strip_nulls(json_build_object('id', albums.id, 'title', albums.title, 'coverId', cover_id)) as album`;

/** What an artist can be found by: all the ways to write its name */
export const artistWords = (artist: string) => `${artist}.search || coalesce(
    (select ' ' || string_agg(artist_names.search, ' ') from artist_names where artist_id = ${artist}.id), '')`;

/**
 * It plays in some song that listeners can see, or the record is its own. Each `offset 0` is looked at for one song, and
 * it stops at the first one: joined, PostgreSQL begins with all the records for each artist
 */
export const artistSeen = (artist: string) => `exists (
    select from tracks where (tracks.artists @> array[${artist}.id]
            or album_id = any(array(select id from albums where artist_id = ${artist}.id)))
        and tracks.published and not withdrawn
        and exists (select from files where files.id = file_id and files.trashed_at is null and missing_at is null offset 0)
        and exists (select from albums where albums.id = album_id and ${ALBUM_SEEN} offset 0))`;

/**
 * In a `with`, instead of all the songs: the ones where an artist plays, `$1`, and the ones of its records. The others are
 * not even looked at
 */
export const ITS_TRACKS = `tracks as materialized (select * from tracks
    where artists @> array[$1::uuid] or album_id = any(array(select id from albums where artist_id = $1)))`;
/** The same with several, `$1`. Each song is there once for each `artist`, and once more if the record is `own` */
export const THEIR_TRACKS = `tracks as materialized (
    select tracks.*, one.id as artist, false as own from unnest($1::uuid[]) as one (id)
        cross join lateral (select * from tracks where artists @> array[one.id] offset 0) as tracks
    union all select tracks.*, artist_id, true from albums join tracks on album_id = albums.id
        where artist_id = any($1::uuid[]))`;
