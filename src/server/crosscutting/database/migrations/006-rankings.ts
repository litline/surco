export const RANKINGS = [
    // How many songs a view shows. Zero: all of them
    'alter table views add top int not null default 0 check (top between 0 and 500)',
    // What everybody listens to lately does not need what was listened to years ago
    'create index plays_day on plays (day)',
];
