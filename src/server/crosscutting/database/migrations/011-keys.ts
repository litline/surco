/** To upload without a browser. With one, only drafts can be made: what each one can ask is in `key-routes.const.ts` */
export const KEYS = [
    `create table upload_keys (
        id uuid primary key,
        hash text not null unique, -- SHA-256: reading the table does not give any key
        user_id uuid not null references users on delete cascade,
        name text not null,
        created_at timestamptz not null default now(),
        used_at timestamptz,
        expires_at timestamptz not null
    )`,
    'create index upload_keys_user on upload_keys (user_id)',
];
