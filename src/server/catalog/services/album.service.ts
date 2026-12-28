import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { AlbumCreate, AlbumOrder, AlbumState, AlbumUpdate, CoverWrite, TrackWrite } from '../../../package';

import { keyOf } from '../../../music/key-of.function';

import { conflict, HTTPError, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { CatalogTokens } from '../catalog.tokens';
import { freeLabel } from '../functions/free-label.function';
import { writeActivity } from '../functions/write-activity.function';
import { IAlbumService, ISyncService } from '../interfaces/services.interface';

interface IAlbumRow {
    id: string;
    artistId: string;
    artist: string;
    title: string;
    label: string;
    released: string | null;
    state: AlbumState;
    next: AlbumState | null;
    publishedAt: Date | null;
}

const WORDS = ['genres', 'moods', 'tags'] as const;

function toWebP(text: string): Buffer {
    const bytes = Buffer.from(text, 'base64');

    if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') {
        throw new HTTPError(400, 'BAD_REQUEST', 'The cover is not a WebP');
    }

    return bytes;
}

@injectable()
export class AlbumService implements IAlbumService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CatalogTokens.ISyncService) private readonly sync: Pick<ISyncService, 'run'>,
    ) {}

    public async create(userId: string, { albumId, songs, ...album }: AlbumCreate) {
        const id = await this.database.transaction(async (transaction) => {
            await this.lock(transaction);

            const row = albumId
                ? await this.find(transaction, albumId)
                : await this.insert(transaction, userId, album);

            if (row.state === 'trashed' || row.next === 'trashed') {
                throw conflict('IN_TRASH', 'The record is in the trash');
            }

            await this.checkFiles(transaction, songs);
            await this.writeSongs(transaction, row.id, songs);
            await this.touch(transaction, row.id);
            await writeActivity(transaction, userId, albumId ? 'changed' : 'created', `${row.artist}: ${row.title}`);

            return row.id;
        });

        await this.sync.run(id);

        return id;
    }

    public async update(userId: string, id: string, { songs, ...changes }: AlbumUpdate) {
        await this.database.transaction(async (transaction) => {
            await this.lock(transaction);

            const row = await this.find(transaction, id);
            const [artist] = changes.artist ? await this.artists(transaction, [changes.artist]) : [row.artistId];
            const title = changes.title === undefined ? row.title : toName(changes.title);
            const released = changes.released === undefined ? row.released : changes.released;
            const moved = artist !== row.artistId || keyOf(title) !== keyOf(row.title) || title !== row.title;
            const label = moved ? await this.label(transaction, { artist, title, released, id }) : row.label;

            await transaction.query(
                `update albums set artist_id = $2, title = $3, label = $4, released = $5, type = coalesce($6, type),
                    license = case when $7 then $8 else license end, credits = case when $9 then $10 else credits end
                 where id = $1`,
                [
                    id,
                    artist,
                    title,
                    label,
                    released,
                    changes.type ?? null,
                    changes.license !== undefined,
                    changes.license?.trim() || null,
                    changes.credits !== undefined,
                    changes.credits?.trim() || null,
                ],
            );

            if (songs) {
                const known = await transaction.query<{ id: string }>(
                    'select file_id as id from tracks where album_id = $1 and file_id = any($2::uuid[])',
                    [id, songs.map((song) => song.id)],
                );

                if (known.length < new Set(songs.map((song) => song.id)).size) {
                    throw notFound('Song');
                }

                await this.writeSongs(transaction, id, songs);
            }

            // What is of the record is written on every song
            await transaction.query('update tracks set dirty = dirty + 1 where album_id = $1', [id]);
            await this.touch(transaction, id);
            await writeActivity(transaction, userId, 'changed', `${changes.artist ?? row.artist}: ${title}`);
        });
        await this.sync.run(id);
    }

    public async setState(userId: string, id: string, order: AlbumOrder) {
        await this.database.transaction(async (transaction) => {
            await this.lock(transaction);

            const { artist, title, state, next, publishedAt } = await this.find(transaction, id);
            const now = next ?? state;

            if ((order === 'restored') !== (now === 'trashed') && !(order === 'trashed' && now === 'trashed')) {
                throw conflict(
                    'WRONG_STATE',
                    order === 'restored' ? 'The record is not in the trash' : 'The record is in the trash',
                );
            }

            if (order === 'published') {
                await this.checkSongs(transaction, id);
            }

            const restored = publishedAt ? 'withdrawn' : 'draft';

            await transaction.query('update albums set next_state = $2 where id = $1', [
                id,
                order === 'restored' ? restored : order,
            ]);
            await this.touch(transaction, id);
            await writeActivity(transaction, userId, order, `${artist}: ${title}`);
        });
        await this.sync.run(id);
    }

    public async setCover(userId: string, id: string, { small, large, fileId }: CoverWrite) {
        const images = [toWebP(small), toWebP(large)];

        await this.database.transaction(async (transaction) => {
            const { artist, title } = await this.find(transaction, id);
            const cover = randomUUID();

            if (fileId) {
                await this.checkImage(transaction, fileId);
            }

            await transaction.query(
                'insert into covers (id, small, large, file_id, dirty) values ($1, $2, $3, $4, 1)',
                [cover, ...images, fileId ?? null],
            );
            // The one of before is deleted later, with its file (`CheckService.clean`)
            await transaction.query('update albums set cover_id = $2 where id = $1', [id, cover]);
            await this.touch(transaction, id);
            await writeActivity(transaction, userId, 'changed', `${artist}: ${title}`);
        });
        await this.sync.run(id);
    }

    public async withdrawTrack(userId: string, id: string, withdrawn: boolean) {
        const [track] = await this.database.query<{ album: string; title: string }>(
            `update tracks set withdrawn = $2 from files
             where file_id = $1 and files.id = file_id and trashed_at is null returning album_id as album, title`,
            [id, withdrawn],
        );

        if (!track) {
            throw notFound('Song');
        }

        // In a record that is published, it goes back to where it was
        await this.database.query(
            `update albums set next_state = case when state = 'published' and not $2
                then coalesce(next_state, 'published') else next_state end where id = $1`,
            [track.album, withdrawn],
        );
        await this.touch(this.database, track.album);
        await writeActivity(this.database, userId, withdrawn ? 'withdrawn' : 'published', track.title);
        await this.sync.run(track.album);
    }

    /** The names of artists and records are decided one at a time */
    private async lock(transaction: IDatabase) {
        await transaction.query('select pg_advisory_xact_lock($1)', [5_872_301]);
    }

    /** Something has changed: it has to be written in Vitral, without waiting for the next try */
    private async touch(database: IDatabase, id: string) {
        await database.query(
            'update albums set dirty = dirty + 1, updated_at = now(), next_attempt_at = now() where id = $1',
            [id],
        );
    }

    private async find(database: IDatabase, id: string): Promise<IAlbumRow> {
        const [row] = await database.query<IAlbumRow>(
            `select albums.id, artist_id as "artistId", name as artist, title, label, released, state,
                next_state as next, published_at as "publishedAt"
             from albums join artists on artists.id = artist_id where albums.id = $1`,
            [id],
        );

        if (!row) {
            throw notFound('Record');
        }

        return row;
    }

    private async insert(
        transaction: IDatabase,
        userId: string,
        { artist, title: written, type, released, license, credits }: Omit<AlbumCreate, 'albumId' | 'songs'>,
    ) {
        const id = randomUUID();
        const title = toName(written);
        const [artistId] = await this.artists(transaction, [artist]);
        const label = await this.label(transaction, { artist: artistId, title, released, id });

        await transaction.query(
            `insert into albums (id, artist_id, title, label, type, released, license, credits, created_by)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
            [id, artistId, title, label, type, released ?? null, license?.trim() || null, credits?.trim() || null, userId],
        );

        return this.find(transaction, id);
    }

    /** Ids of the artists with these names. The ones that do not exist are created */
    private async artists(transaction: IDatabase, names: string[]) {
        const ids: string[] = [];

        for (const written of names) {
            const name = toName(written);
            const [{ id }] = await transaction.query<{ id: string }>(
                `insert into artists (id, name, key) values ($1, $2, $3)
                 on conflict (key) do update set key = excluded.key returning id`,
                [randomUUID(), name, keyOf(name) || name],
            );

            ids.push(id);
        }

        return [...new Set(ids)];
    }

    private async label(
        transaction: IDatabase,
        { artist, title, released, id }: { artist: string; title: string; released?: string | null; id: string },
    ) {
        const others = await transaction.query<{ label: string }>(
            'select label from albums where artist_id = $1 and id <> $2',
            [artist, id],
        );

        return freeLabel(
            title,
            released,
            others.map(({ label }) => label),
        );
    }

    private async checkFiles(transaction: IDatabase, songs: TrackWrite[]) {
        const ids = [...new Set(songs.map(({ id }) => id))];
        const files = await transaction.query<{ kind: string; used: boolean }>(
            `select kind, exists (select from tracks where file_id = files.id) as used from files
             where id = any($1::uuid[]) and trashed_at is null and missing_at is null`,
            [ids],
        );

        if (files.length < songs.length || files.some(({ kind }) => kind !== 'audio')) {
            throw notFound('Song');
        }

        if (files.some(({ used }) => used)) {
            throw conflict('SONG_IN_USE', 'A song can only be in one record');
        }
    }

    private async checkImage(transaction: IDatabase, id: string) {
        const [file] = await transaction.query(
            `select from files where id = $1 and kind = 'image' and trashed_at is null and missing_at is null`,
            [id],
        );

        if (!file) {
            throw notFound('Image');
        }
    }

    private async checkSongs(transaction: IDatabase, id: string) {
        const [song] = await transaction.query(
            `select from tracks join files on files.id = file_id
             where album_id = $1 and trashed_at is null and missing_at is null and not withdrawn limit 1`,
            [id],
        );

        if (!song) {
            throw conflict('EMPTY_RECORD', 'The record has no songs');
        }
    }

    private async writeSongs(transaction: IDatabase, albumId: string, songs: TrackWrite[]) {
        const spelled = await this.spelling(transaction);

        for (const song of songs) {
            const words = WORDS.map((kind) => {
                const written = song[kind].map((word) => {
                    const name = toName(word);

                    return spelled[kind].get(keyOf(name)) ?? name;
                });

                // The next song writes it the same way
                written.forEach((word) => spelled[kind].set(keyOf(word), word));

                return [...new Set(written)];
            });

            await transaction.query(
                `insert into tracks (file_id, album_id, title, artists, disc, track, year, genres, moods, tags)
                 values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 on conflict (file_id) do update set title = excluded.title, artists = excluded.artists,
                    disc = excluded.disc, track = excluded.track, year = excluded.year, genres = excluded.genres,
                    moods = excluded.moods, tags = excluded.tags, dirty = tracks.dirty + 1`,
                [
                    song.id,
                    albumId,
                    toName(song.title),
                    await this.artists(transaction, song.artists),
                    song.disc,
                    song.track ?? null,
                    song.year ?? null,
                    ...words,
                ],
            );
        }
    }

    /** How each word is already written: "pop" is the "Pop" of before */
    private async spelling(transaction: IDatabase) {
        const read = async (kind: (typeof WORDS)[number]) => {
            const rows = await transaction.query<{ word: string }>(`select distinct unnest(${kind}) as word from tracks`);

            return new Map(rows.map(({ word }) => [keyOf(word), word]));
        };

        return { genres: await read('genres'), moods: await read('moods'), tags: await read('tags') };
    }
}
