/** How something is looked for: without capitals nor accents. `searchKey` does the same with what is written */
export const searchColumn = (column: string) =>
    `text generated always as (lower(regexp_replace(normalize(${column}, NFD), '[\\u0300-\\u036f]', '', 'g'))) stored`;

export const LISTENING = [
    `alter table artists add photo_id uuid references covers, add search ${searchColumn('name')}`,
    `alter table albums add search ${searchColumn('title')}`,
    `alter table tracks add search ${searchColumn('title')}`,
    // Songs chosen with a filter, for the first screen. Vitral keeps the filter in a folder, and says which ones they are
    `create table views (
        id uuid primary key,
        name text not null,
        text text not null default '',
        filter jsonb not null,
        sort text not null default 'published',
        cover_id uuid references covers,
        folder_id uuid not null, -- in Vitral
        position int not null,
        created_at timestamptz not null default now()
    )`,
    // One row for each day: it does not say at what times somebody listens to music
    `create table plays (
        user_id uuid not null references users on delete cascade,
        file_id uuid not null references files on delete cascade,
        day date not null default current_date,
        times int not null default 1,
        last_at timestamptz not null default now(),
        primary key (user_id, file_id, day)
    )`,
    'create index plays_file on plays (file_id)',
];
