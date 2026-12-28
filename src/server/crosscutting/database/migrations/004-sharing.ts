/** What devices give each other, so that not everything leaves from the server */
export const SHARING = [
    // What each person says that a song is, after bringing all of it from the server: nobody can pass another audio off
    // as it. `trusted`: of who can change the catalogue
    `create table prints (
        file_id uuid not null references files on delete cascade,
        user_id uuid not null references users on delete cascade,
        print text not null,
        trusted boolean not null,
        primary key (file_id, user_id)
    )`,
    // Where the music came from. Only sums: it does not say who, nor what
    `create table sharing (
        day date primary key default current_date,
        direct bigint not null default 0,
        relayed bigint not null default 0,
        shared bigint not null default 0,
        tries bigint not null default 0,
        reached bigint not null default 0
    )`,
];
