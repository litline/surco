/**
 * What is said outside of the artists of the catalogue, for the recommendations. Nothing of here is shown as if somebody
 * had written it, and all of it can be asked again
 */
export const OUTSIDE = [
    `create table artist_links (
        artist_id uuid primary key references artists on delete cascade,
        mbid uuid, -- who it is in MusicBrainz. Without it, nobody knew it when it was asked
        genres text[] not null default '{}', -- what it usually does
        asked_at timestamptz not null default now()
    )`,
    'create index artist_links_mbid on artist_links (mbid)',
    // Who listens to one listens to the other. They may not be here yet
    `create table artist_likes (
        artist_id uuid not null references artist_links on delete cascade,
        mbid uuid not null,
        key text not null, -- its name, as in \`artists\`
        score float not null check (score > 0),
        primary key (artist_id, mbid)
    )`,
];
