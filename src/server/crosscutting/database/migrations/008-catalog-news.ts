/** Of every row that changes, whatever it changes */
const always = (table: string) =>
    `create trigger ${table}_news after insert or update or delete on ${table} for each row execute function tell_catalog()`;
/** Only of what listeners may be seeing: while somebody uploads, nothing of them changes */
const seen = (table: string, event: string, condition: string) =>
    `create trigger ${table}_${event}_news after ${event} on ${table} for each row when (${condition})
        execute function tell_catalog()`;

/**
 * Says that what listeners see has changed, when the change is already saved. Whoever remembers it forgets it then.
 * Many changes at once are said only one time
 */
export const CATALOG_NEWS = [
    `create function tell_catalog() returns trigger language plpgsql as $$
        begin
            perform pg_notify('catalog', '');
            return null;
        end
    $$`,
    // They are never born published
    seen('albums', 'update', `old.state = 'published' or new.state = 'published'`),
    seen('albums', 'delete', `old.state = 'published'`),
    seen('tracks', 'update', 'old.published or new.published'),
    seen('tracks', 'delete', 'old.published'),
    seen(
        'files',
        'update',
        'old.trashed_at is distinct from new.trashed_at or old.missing_at is distinct from new.missing_at',
    ),
    // Its folder is written while somebody uploads
    seen(
        'artists',
        'update',
        '(old.name, old.photo_id, old.person_id) is distinct from (new.name, new.photo_id, new.person_id)',
    ),
    ...['artist_names', 'memberships', 'views'].map(always),
];
