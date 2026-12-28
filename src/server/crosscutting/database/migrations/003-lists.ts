/** Of each person. They only point to songs: nothing here changes the catalogue */
export const LISTS = [
    `create table favorites (
        user_id uuid not null references users on delete cascade,
        file_id uuid not null references files on delete cascade,
        added_at timestamptz not null default now(),
        primary key (user_id, file_id)
    )`,
    `create table playlists (
        id uuid primary key,
        user_id uuid not null references users on delete cascade,
        name text not null,
        filter jsonb, -- with one it fills by itself, and has no songs of its own
        sort text not null default 'published',
        created_at timestamptz not null default now(),
        updated_at timestamptz not null default now()
    )`,
    'create index playlists_user on playlists (user_id)',
    // A song that is withdrawn stays, without being seen: it may come back
    `create table playlist_tracks (
        playlist_id uuid not null references playlists on delete cascade,
        file_id uuid not null references files on delete cascade,
        position int not null,
        primary key (playlist_id, file_id)
    )`,
];
