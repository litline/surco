import { randomUUID } from 'node:crypto';

import { keyOf } from '../../../music/key-of.function';

import { toName } from '../../crosscutting/common/functions/to-name.function';
import { IDatabase } from '../../crosscutting/database';

export const artistKey = (name: string) => keyOf(name) || name;

/** Whoever has this name, although it is not the first one it has */
export async function findArtist(database: IDatabase, written: string): Promise<string | undefined> {
    const [row] = await database.query<{ id: string }>(
        `select id from (
            select artist_id as id, 1 as place from artist_names where key = $1
            union all select id, 2 from artists where key = $1
         ) as named order by place limit 1`,
        [artistKey(toName(written))],
    );

    return row?.id;
}

export async function findOrAddArtist(database: IDatabase, written: string): Promise<string> {
    const known = await findArtist(database, written);

    if (known) {
        return known;
    }

    const [id, name] = [randomUUID(), toName(written)];

    await database.query('insert into artists (id, name, key) values ($1, $2, $3)', [id, name, artistKey(name)]);

    return id;
}

/**
 * SQL: somebody has written who the artist is. It is not lost because it has no music, now or yet: its next record
 * finds it as it was
 */
export const IS_LINKED = `(exists (select from artists as other where other.person_id = artists.person_id and other.id <> artists.id)
    or exists (select from memberships where artists.id in (group_id, member_id))
    or exists (select from artist_names where artist_id = artists.id))`;

/** These artists are one person, and so is whoever was already one with any of them */
export async function joinPeople(database: IDatabase, ids: string[]) {
    await database.query(
        `update artists set person_id = $2 where id = any($1::uuid[])
            or person_id in (select person_id from artists where id = any($1::uuid[]))`,
        [ids, randomUUID()],
    );
}

/**
 * `Kami aka Kiki Sound`: one person with two names to sign. Who is not in the catalogue yet has to be there from now on:
 * as another way to write the first one, its own records would be signed by the other. Two can become one later, and one
 * can not become two
 */
export async function writeAlias(database: IDatabase, { artist, other }: { artist: string; other: string }) {
    const one = await findArtist(database, artist);
    const another = one && (await findOrAddArtist(database, other));

    if (another && one !== another) {
        await joinPeople(database, [one, another]);
    }
}
