import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { List, ListCreate, ListUpdate, Song, SongFilter, SongOrder } from '../../../package';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { conflict, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { MusicTokens } from '../../music';
import { SEEN_TRACKS, SONG_COLUMNS, TRACK_SEEN } from '../../music/consts/seen.const';
import { ISongService } from '../../music/interfaces/music.service.interface';

import { IListService } from '../interfaces/list.service.interface';

/** The same songs, from a table that points to them */
const JOINED = SEEN_TRACKS.replace('tracks', 'tracks using (file_id)');
/** In a list, and how many favourites are shown */
const MOST = 1000;
/** Of each person */
const LISTS = 500;

interface IListRow {
    id: string;
    name: string;
    filter: SongFilter | null;
    order: SongOrder;
    updatedAt: Date;
    tracks: number;
    coverId: string | null;
}

@injectable()
export class ListService implements IListService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(MusicTokens.ISongService) private readonly songService: Pick<ISongService, 'songs'>,
    ) {}

    public async mine(userId: string) {
        const [favorites, lists] = await Promise.all([
            this.database.query<{ id: string }>(
                `select file_id as id from favorites join ${JOINED}
                 where favorites.user_id = $1 and ${TRACK_SEEN} order by added_at desc, file_id`,
                [userId],
            ),
            this.find(userId),
        ]);

        return { favorites: favorites.map(({ id }) => id), lists: lists.map(toList) };
    }

    public async favorites(userId: string) {
        const songs = await this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS} join favorites using (file_id)
             where favorites.user_id = $1 and ${TRACK_SEEN} order by added_at desc, file_id limit $2`,
            [userId, MOST + 1],
        );

        return { songs: songs.slice(0, MOST).map((song) => withoutNulls(song)), more: songs.length > MOST };
    }

    public async setFavorite(userId: string, songId: string, favorite: boolean) {
        if (!favorite) {
            await this.database.query('delete from favorites where user_id = $1 and file_id = $2', [userId, songId]);

            return;
        }

        const [song] = await this.seen([songId]);

        if (!song) {
            throw notFound('Song');
        }

        await this.database.query(
            'insert into favorites (user_id, file_id) values ($1, $2) on conflict do nothing',
            [userId, songId],
        );
    }

    public async one(userId: string, id: string) {
        const row = await this.get(userId, id);

        if (row.filter) {
            return { ...toList(row), ...(await this.songService.songs(row.filter, row.order)) };
        }

        const songs = await this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS} join playlist_tracks using (file_id)
             where playlist_id = $1 and ${TRACK_SEEN} order by position, file_id`,
            [id],
        );

        return { ...toList(row), songs: songs.map((song) => withoutNulls(song)), more: false };
    }

    public async create(userId: string, { name, filter, order = 'published' }: ListCreate) {
        const id = randomUUID();
        const lists = await this.database.query('select from playlists where user_id = $1', [userId]);

        if (lists.length >= LISTS) {
            throw conflict('TOO_MANY_LISTS', `Nobody can have more than ${LISTS} lists`);
        }

        await this.database.query(
            'insert into playlists (id, user_id, name, filter, sort) values ($1, $2, $3, $4::jsonb, $5)',
            [id, userId, toName(name), filter ? JSON.stringify(filter) : null, order],
        );

        return toList(await this.get(userId, id));
    }

    public async update(userId: string, id: string, { name, filter, order }: ListUpdate) {
        const row = await this.get(userId, id);

        // What is chosen by hand would be lost
        if (filter && !row.filter) {
            throw conflict('LIST_OF_SONGS', 'This list has songs of its own');
        }

        await this.database.query(
            `update playlists set name = $2, filter = $3::jsonb, sort = $4, updated_at = now() where id = $1`,
            [
                id,
                name === undefined ? row.name : toName(name),
                (filter ?? row.filter) ? JSON.stringify(filter ?? row.filter) : null,
                order ?? row.order,
            ],
        );

        return toList(await this.get(userId, id));
    }

    public async delete(userId: string, id: string) {
        await this.get(userId, id);
        await this.database.query('delete from playlists where id = $1', [id]);
    }

    public add(userId: string, id: string, songIds: string[]) {
        return this.change(userId, id, async (database) => {
            const known = new Set(
                (await this.seen(songIds, database)).map((song) => song.id),
            );
            const added = await database.query(
                `insert into playlist_tracks (playlist_id, file_id, position)
                 select $1, wanted.id, wanted.position + (
                    select coalesce(max(position), 0) from playlist_tracks where playlist_id = $1
                 ) from unnest($2::uuid[]) with ordinality as wanted (id, position)
                 on conflict do nothing returning file_id`,
                [id, [...new Set(songIds)].filter((song) => known.has(song))],
            );
            const all = await database.query('select from playlist_tracks where playlist_id = $1', [id]);

            // It is not written: the transaction fails
            if (all.length > MOST) {
                throw conflict('LIST_FULL', `A list can not have more than ${MOST} songs`);
            }

            return { added: added.length };
        });
    }

    public async remove(userId: string, id: string, songId: string) {
        await this.change(userId, id, (database) =>
            database.query('delete from playlist_tracks where playlist_id = $1 and file_id = $2', [id, songId]),
        );
    }

    public async sort(userId: string, id: string, songIds: string[]) {
        await this.change(userId, id, (database) =>
            database.query(
                `update playlist_tracks set position = sorted.position from (
                    select file_id, row_number() over (order by wanted.position nulls last, playlist_tracks.position)
                        as position
                    from playlist_tracks
                    left join unnest($2::uuid[]) with ordinality as wanted (id, position) on wanted.id = file_id
                    where playlist_id = $1
                 ) as sorted where playlist_id = $1 and playlist_tracks.file_id = sorted.file_id`,
                [id, songIds],
            ),
        );
    }

    /** Its songs, one change after the other: two devices can do it at once */
    private change<T>(userId: string, id: string, work: (database: IDatabase) => Promise<T>) {
        return this.database.transaction(async (database) => {
            const [row] = await database.query<{ filter: SongFilter | null }>(
                'select filter from playlists where id = $1 and user_id = $2 for update',
                [id, userId],
            );

            if (!row) {
                throw notFound('List');
            }

            if (row.filter) {
                throw conflict('SMART_LIST', 'This list fills by itself');
            }

            const result = await work(database);

            await database.query('update playlists set updated_at = now() where id = $1', [id]);

            return result;
        });
    }

    private async get(userId: string, id: string) {
        const row = (await this.find(userId, id))[0];

        if (!row) {
            throw notFound('List');
        }

        return row;
    }

    /** With how many songs can be listened to now, and the cover of the first one that has it */
    private find(userId: string, id: string | null = null) {
        return this.database.query<IListRow>(
            `select id, name, filter, sort as order, updated_at as "updatedAt",
                (select count(*)::int from playlist_tracks join ${JOINED}
                    where playlist_id = playlists.id and ${TRACK_SEEN}) as tracks,
                (select cover_id from playlist_tracks join ${JOINED}
                    where playlist_id = playlists.id and ${TRACK_SEEN} and cover_id is not null
                    order by position, file_id limit 1) as "coverId"
             from playlists where user_id = $1 and ($2::uuid is null or id = $2)
             order by playlists.updated_at desc, id`,
            [userId, id],
        );
    }

    private seen(ids: string[], database = this.database) {
        return database.query<{ id: string }>(
            `select file_id as id from ${SEEN_TRACKS} where file_id = any($1::uuid[]) and ${TRACK_SEEN}`,
            [ids],
        );
    }
}

/** The ones that fill by themselves do not say how many there are: Vitral would have to be asked about each one */
function toList({ filter, order, tracks, updatedAt, ...list }: IListRow): List {
    return withoutNulls({
        ...list,
        updatedAt: updatedAt.toISOString(),
        ...(filter ? { filter, order } : { tracks }),
    }) as List;
}
