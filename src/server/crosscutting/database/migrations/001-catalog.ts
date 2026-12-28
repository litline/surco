export const CATALOG = [
    `create table users (
        id uuid primary key, -- identity of Ory
        name text not null,
        email text,
        created_at timestamptz not null default now(),
        last_seen_at timestamptz not null default now()
    )`,
    `create table sessions (
        id text primary key, -- SHA-256 of the cookie: reading the table does not give any session
        user_id uuid not null references users on delete cascade,
        id_token text,
        refresh_token text,
        checked_at timestamptz not null default now(), -- last time Ory said it is still valid
        expires_at timestamptz not null
    )`,
    'create index sessions_user on sessions (user_id)',
    `create table artists (
        id uuid primary key,
        name text not null,
        key text not null unique, -- its name without accents nor capitals: two ways of writing it are the same one
        folder_id uuid, -- in Vitral
        created_at timestamptz not null default now()
    )`,
    // They never change: another cover is another row, so a browser can keep it for ever
    `create table covers (
        id uuid primary key,
        small bytea not null,
        large bytea not null,
        file_id uuid, -- the original, in Vitral
        dirty int not null default 0,
        created_at timestamptz not null default now()
    )`,
    // `dirty` counts the changes that are not in Vitral. Zero: it has all of them
    `create table albums (
        id uuid primary key,
        artist_id uuid not null references artists,
        title text not null,
        label text not null, -- the title or, when the artist has two with the same one, something to tell them apart
        type text not null check (type in ('album', 'ep', 'single', 'compilation')),
        released text,
        license text,
        credits text,
        cover_id uuid references covers,
        folder_id uuid, -- in Vitral
        state text not null default 'draft' check (state in ('draft', 'published', 'withdrawn', 'trashed')),
        next_state text check (next_state in ('draft', 'published', 'withdrawn', 'trashed')), -- until Vitral has it
        dirty int not null default 1,
        attempts int not null default 0,
        next_attempt_at timestamptz not null default now(),
        error text,
        published_at timestamptz,
        trashed_at timestamptz,
        created_by uuid references users on delete set null,
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now(),
        unique (artist_id, label)
    )`,
    // Everything that Surco has in Vitral, from before its first byte arrives
    `create table files (
        id uuid primary key, -- the one of Vitral
        user_id uuid references users on delete set null,
        kind text not null check (kind in ('audio', 'image')),
        name text not null, -- the ones it had in the device: with them it is known when it is chosen again
        path text not null default '',
        size bigint not null,
        modified_at timestamptz,
        media_type text not null default '',
        metadata jsonb not null default '{}', -- what it says about itself
        tag_ids int[] not null default '{}', -- the ones that Surco has written on it
        created_at timestamptz not null default now(),
        arrived_at timestamptz,
        missing_at timestamptz, -- Vitral does not have it anymore
        trashed_at timestamptz
    )`,
    'create index files_known on files (size, name)',
    // Vitral says which songs there are. This is how each one is shown
    `create table tracks (
        file_id uuid primary key references files on delete cascade,
        album_id uuid not null references albums on delete cascade,
        title text not null,
        artists uuid[] not null,
        disc int not null default 1,
        track int,
        year int,
        genres text[] not null default '{}',
        moods text[] not null default '{}',
        tags text[] not null default '{}',
        withdrawn boolean not null default false,
        published boolean not null default false,
        dirty int not null default 1
    )`,
    'create index tracks_album on tracks (album_id)',
    'create index tracks_artists on tracks using gin (artists)',
    'create table settings (key text primary key, value text not null)',
    `create table activity (
        id bigint generated always as identity primary key,
        user_id uuid references users on delete set null,
        action text not null,
        subject text not null, -- as it was called then
        at timestamptz not null default now()
    )`,
];
