import { inject, injectable } from 'inversify';

import { Artist, ArtistNames, ArtistNamesUpdate } from '../../../package';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { conflict, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { CatalogTokens } from '../catalog.tokens';
import { artistKey, findArtist, IS_LINKED, joinPeople } from '../functions/artist-names.function';
import { freeLabel } from '../functions/free-label.function';
import { lockNames } from '../functions/lock-names.function';
import { writeActivity } from '../functions/write-activity.function';
import { IArtistNamesService, ISyncService, IViewService } from '../interfaces/services.interface';

/**
 * How an artist is called, who else it is, and in which groups it is. All of it is only here, except when two artists
 * become one: their songs are written again in Vitral
 */
@injectable()
export class ArtistNamesService implements IArtistNamesService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CatalogTokens.ISyncService) private readonly sync: Pick<ISyncService, 'run'>,
        @inject(CatalogTokens.IViewService) private readonly views: Pick<IViewService, 'refresh'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {}

    public async one(id: string): Promise<ArtistNames> {
        const [artist] = await this.database.query<Artist>('select id, name from artists where id = $1', [id]);

        if (!artist) {
            throw notFound('Artist');
        }

        const others = (condition: string) =>
            this.database.query<Artist>(`select id, name from artists where ${condition} order by search, id`, [id]);
        const [names, also, groups, members] = await Promise.all([
            this.database.query<{ name: string }>('select name from artist_names where artist_id = $1 order by search', [id]),
            others('id <> $1 and person_id = (select person_id from artists where id = $1)'),
            others('id in (select group_id from memberships where member_id = $1)'),
            others('id in (select member_id from memberships where group_id = $1)'),
        ]);

        return { ...artist, names: names.map(({ name }) => name), also, groups, members };
    }

    public async update(userId: string, id: string, { names, also, groups, members, join = false }: ArtistNamesUpdate) {
        const albums = await this.database.transaction(async (transaction) => {
            await lockNames(transaction);

            const [artist] = await transaction.query<Artist>('select id, name from artists where id = $1', [id]);

            if (!artist) {
                throw notFound('Artist');
            }

            // Before the names: who becomes this one can not be anybody else
            await this.writePerson(transaction, id, await this.find(transaction, id, also));
            await this.writeGroups(transaction, id, 'member_id', 'group_id', await this.find(transaction, id, groups));
            await this.writeGroups(transaction, id, 'group_id', 'member_id', await this.find(transaction, id, members));

            const changed = await this.writeNames(transaction, id, names, join);

            await transaction.query(`update views set dirty = true where filter ? 'artists'`);
            await writeActivity(transaction, userId, 'changed', artist.name);

            return changed;
        });

        for (const album of albums) {
            await this.sync.run(album);
        }

        // It is tried again by itself: what was asked is already done
        await this.views.refresh().catch((error) => this.loggerService.warn('Views not written in Vitral', { error }));
    }

    /** By their names, as in the records. None of them is this one */
    private async find(transaction: IDatabase, id: string, names: string[]) {
        const found = new Set<string>();

        for (const name of names) {
            const one = await findArtist(transaction, name);

            if (!one) {
                throw notFound('Artist');
            }

            found.add(one);
        }

        found.delete(id);

        return [...found];
    }

    private async writePerson(transaction: IDatabase, id: string, also: string[]) {
        const before = await transaction.query<{ id: string }>(
            'select id from artists where id <> $1 and person_id = (select person_id from artists where id = $1)',
            [id],
        );
        const gone = before.filter((one) => !also.includes(one.id)).map((one) => one.id);

        await transaction.query('update artists set person_id = null where id = any($1::uuid[])', [[id, ...gone]]);

        // They are not this one, and they are still the same person
        if (gone.length > 1) {
            await joinPeople(transaction, gone);
        }

        if (also.length) {
            // Whoever they already were comes with them
            await joinPeople(transaction, [id, ...also]);
        }
    }

    private async writeGroups(transaction: IDatabase, id: string, own: string, other: string, wanted: string[]) {
        await transaction.query(`delete from memberships where ${own} = $1 and ${other} <> all($2::uuid[])`, [id, wanted]);
        await transaction.query(
            `insert into memberships (${own}, ${other}) select $1, unnest($2::uuid[]) on conflict do nothing`,
            [id, wanted],
        );
    }

    /** Returns the records that have to be written again */
    private async writeNames(transaction: IDatabase, id: string, written: string[], join: boolean) {
        const names = new Map(written.map(toName).map((name) => [artistKey(name), name]));
        const albums = new Set<string>();

        await transaction.query('delete from artist_names where artist_id = $1 and key <> all($2::text[])', [
            id,
            [...names.keys()],
        ]);

        for (const [key, name] of names) {
            const [taken] = await transaction.query<{ artist: string }>(
                'select artist_id as artist from artist_names where key = $1',
                [key],
            );
            const [other] = await transaction.query<{ id: string; used: boolean }>(
                `select id, exists (select from albums where artist_id = artists.id)
                    or exists (select from tracks where artists @> array[artists.id]) or ${IS_LINKED} as used
                 from artists where key = $1`,
                [key],
            );

            // Its own name
            if (other?.id === id) {
                continue;
            }

            if (taken && taken.artist !== id) {
                throw conflict('NAME_IN_USE', `"${name}" is already another name of an artist`);
            }

            if (other?.used && !taken) {
                if (!join) {
                    throw conflict('ARTIST_EXISTS', `"${name}" is already an artist`);
                }

                (await this.become(transaction, other.id, id)).forEach((album) => albums.add(album));
            }

            await transaction.query(
                `insert into artist_names (key, name, artist_id, former_id) values ($1, $2, $3, $4)
                 on conflict (key) do update set name = excluded.name`,
                [key, name, id, other?.id ?? null],
            );
        }

        return albums;
    }

    /**
     * Everything of an artist is of another one from now on. It stays without music until it is cleaned, because its
     * folder in Vitral still has records inside. Returns the ones that have changed
     */
    private async become(transaction: IDatabase, from: string, to: string) {
        const changed = new Set<string>();
        const own = await transaction.query<{ id: string; title: string; released: string | null }>(
            'select id, title, released from albums where artist_id = $1 order by created_at, id',
            [from],
        );

        for (const { id, title, released } of own) {
            const taken = await transaction.query<{ label: string }>('select label from albums where artist_id = $1', [to]);
            const label = freeLabel(
                title,
                released,
                taken.map((one) => one.label),
            );

            await transaction.query('update albums set artist_id = $2, label = $3 where id = $1', [id, to, label]);
            await transaction.query('update tracks set dirty = dirty + 1 where album_id = $1', [id]);
            changed.add(id);
        }

        const songs = await transaction.query<{ album: string }>(
            `update tracks set dirty = dirty + 1, artists = array(
                select one from unnest(array_replace(artists, $1::uuid, $2::uuid)) with ordinality as playing (one, place)
                group by one order by min(place)
             ) where artists @> array[$1::uuid] returning album_id as album`,
            [from, to],
        );
        songs.forEach(({ album }) => changed.add(album));

        await transaction.query(
            'update albums set dirty = dirty + 1, updated_at = now(), next_attempt_at = now() where id = any($1::uuid[])',
            [[...changed]],
        );
        await transaction.query('update artist_names set artist_id = $2 where artist_id = $1', [from, to]);
        await this.inherit(transaction, from, to);

        for (const table of ['views', 'playlists']) {
            await transaction.query(
                `update ${table} set filter = jsonb_set(filter, '{artists}', (
                    select jsonb_agg(distinct case when one = $1::text then $2::text else one end)
                    from jsonb_array_elements_text(filter->'artists') as one
                 )) where filter->'artists' ? $1::text`,
                [from, to],
            );
        }

        return changed;
    }

    /** Who it was, its groups and its photo */
    private async inherit(transaction: IDatabase, from: string, to: string) {
        const people = await transaction.query('select from artists where id = $1 and person_id is not null', [from]);

        if (people.length) {
            await joinPeople(transaction, [from, to]);
        }

        for (const [own, other] of [
            ['group_id', 'member_id'],
            ['member_id', 'group_id'],
        ]) {
            await transaction.query(
                `insert into memberships (${own}, ${other})
                 select $2, ${other} from memberships where ${own} = $1 and ${other} <> $2 on conflict do nothing`,
                [from, to],
            );
        }

        await transaction.query('delete from memberships where group_id = $1 or member_id = $1', [from]);
        await transaction.query(
            'update artists set photo_id = coalesce(photo_id, (select photo_id from artists where id = $1)) where id = $2',
            [from, to],
        );
        await transaction.query('update artists set person_id = null, photo_id = null where id = $1', [from]);
        // Alone, it is not anybody else
        await transaction.query(
            `update artists set person_id = null where id = $1
                and not exists (select from artists as other where other.person_id = artists.person_id and other.id <> $1)`,
            [to],
        );
    }
}
