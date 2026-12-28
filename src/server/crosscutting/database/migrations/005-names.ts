import { searchColumn } from './002-listening';

/** An artist can have several names, and be in several groups */
export const NAMES = [
    // Other ways to write the same one. Whoever writes them means that artist, and nobody sees them on the songs
    `create table artist_names (
        key text primary key, -- as the one of \`artists\`, and before it: the artist that had it may still be there
        name text not null,
        artist_id uuid not null references artists on delete cascade,
        former_id uuid, -- of the artist that it was, for the addresses that somebody has kept
        search ${searchColumn('name')}
    )`,
    'create index artist_names_artist on artist_names (artist_id)',
    'create index artist_names_former on artist_names (former_id)',
    // The same in all the artists that are one person. Each one signs its own records
    'alter table artists add person_id uuid',
    'create index artists_person on artists (person_id)',
    `create table memberships (
        group_id uuid not null references artists on delete cascade,
        member_id uuid not null references artists on delete cascade,
        primary key (group_id, member_id),
        check (group_id <> member_id)
    )`,
    'create index memberships_member on memberships (member_id)',
    // Its filter means something else in Vitral, and it is not written there yet
    'alter table views add dirty boolean not null default false',
];
