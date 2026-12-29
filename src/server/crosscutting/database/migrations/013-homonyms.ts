/** Two artists can have the same name. Who each one is is its id, and what tells them apart is only for people */
export const HOMONYMS = [
    'alter table artists drop constraint artists_key_key',
    'create index artists_key on artists (key)',
    // `called` is the key of its name with its detail: what is written somewhere has to mean only one of them
    `alter table artists add detail text not null default '', add called text,
        add tagged boolean not null default true -- its tags in Vitral have its id`,
    'update artists set called = key, tagged = false',
    // Who became another one, for the addresses that somebody has kept. It is not found by its name anymore
    `create table former_artists (
        id uuid primary key,
        artist_id uuid not null references artists on delete cascade
    )`,
    'create index former_artists_artist on former_artists (artist_id)',
    `insert into former_artists (id, artist_id)
        select former_id, artist_id from artist_names where former_id is not null on conflict do nothing`,
    'update artists set called = id::text where id in (select id from former_artists)',
    'alter table artists alter called set not null, add constraint artists_called unique (called)',
    'alter table artist_names drop column former_id',
    // Artists that may be others with the same name: whoever wrote them could not say which one
    `alter table albums add unsure uuid[] not null default '{}'`,
    // Outside, its songs are of several
    'alter table artist_links add mixed boolean not null default false',
    'drop trigger artists_update_news on artists',
    `create trigger artists_update_news after update on artists for each row
        when ((old.name, old.detail, old.photo_id, old.person_id)
            is distinct from (new.name, new.detail, new.photo_id, new.person_id))
        execute function tell_catalog()`,
];
