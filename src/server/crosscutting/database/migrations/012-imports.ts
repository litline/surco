/** Links that wait for somebody to bring their music. Each one ends in drafts */
export const IMPORTS = [
    `create table imports (
        id uuid primary key,
        url text not null unique, -- always written the same way (read-link.function.ts)
        kind text not null check (kind in ('list', 'video')),
        user_id uuid references users on delete set null, -- who asked for it
        state text not null default 'waiting' check (state in ('waiting', 'working', 'done', 'failed')),
        title text,
        done int, -- songs that are already here, of the ones it has
        total int,
        error text,
        albums uuid[] not null default '{}', -- the drafts that came out of it
        attempts int not null default 0,
        created_at timestamptz not null default now(),
        seen_at timestamptz -- the last time that who does it said something
    )`,
    'create index imports_waiting on imports (created_at) where state in (\'waiting\', \'working\')',
];
