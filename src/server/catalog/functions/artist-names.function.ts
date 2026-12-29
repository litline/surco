import { randomUUID } from 'node:crypto';

import { ArtistRef } from '../../../package';

import { keyOf } from '../../../music/key-of.function';
import { labelOf } from '../../../music/label-of.function';

import { notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { IDatabase } from '../../crosscutting/database';

export const artistKey = (name: string) => keyOf(name) || name;

/** SQL: it is still somebody, and not who became another one */
export const IS_SOMEBODY = 'not exists (select from former_artists where former_artists.id = artists.id)';

/**
 * Whoever has this name, although it is not the first one it has. Several can have it, unless what is written also says
 * what tells it apart
 */
export async function findArtists(database: IDatabase, written: string): Promise<string[]> {
    const rows = await database.query<{ id: string; exact: boolean }>(
        `select id, called = $1 and detail <> '' as exact from artists
         where (key = $1 or called = $1 or id in (select artist_id from artist_names where key = $1)) and ${IS_SOMEBODY}
         order by created_at, id`,
        [artistKey(toName(written))],
    );
    const exact = rows.find((row) => row.exact);

    return exact ? [exact.id] : rows.map(({ id }) => id);
}

/** Creates one more, although there are others with its name */
export async function addArtist(database: IDatabase, written: string, more = ''): Promise<string> {
    const [id, name, detail] = [randomUUID(), toName(written), more && toName(more)];

    await database.query('insert into artists (id, name, key, detail, called) values ($1, $2, $3, $4, $5)', [
        ...[id, name, artistKey(name), detail],
        artistKey(labelOf({ name, detail })),
    ]);

    return id;
}

/** Who has this id now. It may have become another one */
export async function artistOf(database: IDatabase, id: string): Promise<string> {
    const [row] = await database.query<{ id: string }>(
        `select coalesce((select artist_id from former_artists where id = $1), (select id from artists where id = $1)) as id`,
        [id],
    );

    if (!row.id) {
        throw notFound('Artist');
    }

    return row.id;
}

/** The one with this name and what tells it apart. It is created if it is not there */
async function detailed(database: IDatabase, { name, detail }: { name: string; detail: string }) {
    const label = artistKey(labelOf({ name: toName(name), detail: toName(detail) }));
    const [row] = await database.query<{ id: string }>('select id from artists where called = $1', [label]);

    return row?.id ?? addArtist(database, name, detail);
}

/** Of several with the same name, who has more songs with these artists or, if none has them, more songs */
async function likely(database: IDatabase, ids: string[], company: string[]) {
    const [row] = await database.query<{ id: string }>(
        `select wanted.id from unnest($1::uuid[]) with ordinality as wanted (id, place)
         left join tracks on artists @> array[wanted.id]
         group by wanted.id, place
         order by count(*) filter (where artists && $2::uuid[]) desc, count(file_id) desc, place limit 1`,
        [ids, company],
    );

    return row.id;
}

/** Says who is who while a record is written, and remembers what it was not sure of */
export class ArtistFinder {
    /** Somebody has said which one it is */
    public readonly said = new Set<string>();
    /** There are others with its name, and nobody has said which one it is */
    public readonly unsure = new Set<string>();

    /** `there` are the ones that the record already has: a name that one of them has means that one */
    constructor(
        private readonly database: IDatabase,
        private readonly there: string[] = [],
    ) {}

    /** `company` are the others in the same record. Who does not exist is created */
    public async find(ref: ArtistRef, company: string[] = []): Promise<string> {
        if (typeof ref === 'string') {
            return this.named(ref, company);
        }

        const id = 'id' in ref ? await artistOf(this.database, ref.id) : await detailed(this.database, ref);

        (('unsure' in ref && ref.unsure) ? this.unsure : this.said).add(id);

        return id;
    }

    /** Each one once */
    public async all(refs: ArtistRef[], company: string[] = []) {
        const ids: string[] = [];

        for (const ref of refs) {
            ids.push(await this.find(ref, company));
        }

        return [...new Set(ids)];
    }

    /** Nobody, when several can be it */
    public async only(ref: ArtistRef): Promise<string | undefined> {
        const found = typeof ref === 'string' ? await findArtists(this.database, ref) : [await this.find(ref)];

        return found.length > 1 ? this.present(found) : (found[0] ?? this.find(ref));
    }

    private async named(name: string, company: string[]) {
        const found = await findArtists(this.database, name);

        if (found.length < 2) {
            return found[0] ?? addArtist(this.database, name);
        }

        const id = this.present(found) ?? (await likely(this.database, found, company));

        if (!this.there.includes(id) && !this.said.has(id)) {
            this.unsure.add(id);
        }

        return id;
    }

    /** The only one of them that is in this record */
    private present(ids: string[]) {
        const known = ids.filter((id) => this.there.includes(id) || this.said.has(id) || this.unsure.has(id));

        return known.length === 1 ? known[0] : undefined;
    }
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
 * as another way to write the first one, its own records would be signed by the other. Two can become one later. When it
 * is not clear who one of them is, nothing is written
 */
export async function writeAlias(
    database: IDatabase,
    finder: ArtistFinder,
    { artist, other }: { artist: ArtistRef; other: ArtistRef },
) {
    // Who has the record is already there
    if (typeof artist === 'string' && !(await findArtists(database, artist)).length) {
        return;
    }

    const one = await finder.only(artist);
    const another = one && (await finder.only(other));

    if (another && one !== another) {
        await joinPeople(database, [one, another]);
    }
}
