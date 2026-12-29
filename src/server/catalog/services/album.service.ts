import { inject, injectable } from 'inversify';
import { randomUUID } from 'node:crypto';

import { AlbumCreate, AlbumOrder, AlbumState, AlbumUpdate, CoverWrite, TrackWrite } from '../../../package';

import { keyOf } from '../../../music/key-of.function';

import { conflict, notFound } from '../../crosscutting/common/errors/http-error';
import { toName } from '../../crosscutting/common/functions/to-name.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { CatalogTokens } from '../catalog.tokens';
import { ArtistFinder, writeAlias } from '../functions/artist-names.function';
import { freeLabel } from '../functions/free-label.function';
import { lockNames } from '../functions/lock-names.function';
import { toCover } from '../functions/to-cover.function';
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
    unsure: string[];
}

const WORDS = ['genres', 'moods', 'tags'] as const;

@injectable()
export class AlbumService implements IAlbumService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(CatalogTokens.ISyncService) private readonly sync: Pick<ISyncService, 'run'>,
    ) {}

    public async create(userId: string, { albumId, songs, aliases = [], ...album }: AlbumCreate) {
        const id = await this.database.transaction(async (transaction) => {
            await lockNames(transaction);

            const finder = await this.finder(transaction, albumId);
            const row = albumId
                ? await this.find(transaction, albumId)
                : await this.insert(transaction, userId, album, finder);

            if (row.state === 'trashed' || row.next === 'trashed') {
                throw conflict('IN_TRASH', 'The record is in the trash');
            }

            await this.checkFiles(transaction, songs);
            await this.writeSongs(transaction, row, songs, finder);
            await this.writeAliases(transaction, aliases, finder);
            await this.writeUnsure(transaction, row, finder);
            await this.touch(transaction, row.id);
            await writeActivity(transaction, userId, albumId ? 'changed' : 'created', `${row.artist}: ${row.title}`);

            return row.id;
        });

        await this.sync.run(id);

        return id;
    }

    public async update(userId: string, id: string, { songs, aliases = [], ...changes }: AlbumUpdate) {
        await this.database.transaction(async (transaction) => {
            await lockNames(transaction);

            const row = await this.find(transaction, id);
            const finder = await this.finder(transaction, id);
            const artist = changes.artist ? await finder.find(changes.artist) : row.artistId;
            const title = changes.title === undefined ? row.title : toName(changes.title);
            const released = changes.released === undefined ? row.released : changes.released;
            const moved = artist !== row.artistId || keyOf(title) !== keyOf(row.title) || title !== row.title;
            const label = moved ? await this.label(transaction, { artist, title, released, id }) : row.label;

            await transaction.query(
                `update albums set artist_id = $2, title = $3, label = $4, released = $5, type = coalesce($6, type),
                    license = case when $7 then $8 else license end, credits = case when $9 then $10 else credits end,
                    note = case when $11 then $12 else note end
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
                    changes.note !== undefined,
                    changes.note?.trim() || null,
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

                await this.writeSongs(transaction, { id, artistId: artist }, songs, finder);
            }

            await this.writeAliases(transaction, aliases, finder);
            await this.writeUnsure(transaction, row, finder);

            // What is of the record is written on every song
            await transaction.query('update tracks set dirty = dirty + 1 where album_id = $1', [id]);
            await this.touch(transaction, id);
            await writeActivity(transaction, userId, 'changed', `${(await this.find(transaction, id)).artist}: ${title}`);
        });
        await this.sync.run(id);
    }

    public async setState(userId: string, id: string, order: AlbumOrder) {
        await this.database.transaction(async (transaction) => {
            await lockNames(transaction);

            const { artist, title, state, next, publishedAt, unsure } = await this.find(transaction, id);
            const now = next ?? state;

            if ((order === 'restored') !== (now === 'trashed') && !(order === 'trashed' && now === 'trashed')) {
                throw conflict(
                    'WRONG_STATE',
                    order === 'restored' ? 'The record is not in the trash' : 'The record is in the trash',
                );
            }

            if (order === 'published') {
                if (unsure.length) {
                    throw conflict('ARTIST_UNSURE', 'There are several artists with the same name, and nobody has said which one it is');
                }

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
        const images = [toCover(small), toCover(large)];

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
                next_state as next, published_at as "publishedAt", unsure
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
        { artist, title: written, type, released, license, credits, note }: Omit<AlbumCreate, 'albumId' | 'aliases' | 'songs'>,
        finder: ArtistFinder,
    ) {
        const id = randomUUID();
        const title = toName(written);
        const artistId = await finder.find(artist);
        const label = await this.label(transaction, { artist: artistId, title, released, id });

        await transaction.query(
            `insert into albums (id, artist_id, title, label, type, released, license, credits, note, created_by)
             values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
            [
                ...[id, artistId, title, label, type, released ?? null],
                ...[license?.trim() || null, credits?.trim() || null, note?.trim() || null, userId],
            ],
        );

        return this.find(transaction, id);
    }

    /** Who is already in the record is who its names mean. A new one has nobody */
    private async finder(transaction: IDatabase, id?: string) {
        const there = await transaction.query<{ id: string }>(
            `select artist_id as id from albums where id = $1
             union select unnest(artists) from tracks where album_id = $1`,
            [id ?? null],
        );

        return new ArtistFinder(
            transaction,
            there.map((one) => one.id),
        );
    }

    /** The ones that nobody has said yet, of the ones that it still has */
    private async writeUnsure(transaction: IDatabase, { id, unsure }: IAlbumRow, finder: ArtistFinder) {
        const wanted = [...unsure.filter((one) => !finder.said.has(one)), ...finder.unsure];

        await transaction.query(
            `update albums set unsure = array(
                select unnest($2::uuid[]) intersect (
                    select artist_id from albums where id = $1 union select unnest(artists) from tracks where album_id = $1
                )
             ) where id = $1`,
            [id, wanted],
        );
    }

    /** What the songs said about who is who, once it is confirmed */
    private async writeAliases(transaction: IDatabase, aliases: NonNullable<AlbumCreate['aliases']>, finder: ArtistFinder) {
        for (const alias of aliases) {
            await writeAlias(transaction, finder, alias);
        }

        if (aliases.length) {
            await transaction.query(`update views set dirty = true where filter ? 'everyName'`);
        }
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

    private async writeSongs(
        transaction: IDatabase,
        { id: albumId, artistId }: Pick<IAlbumRow, 'artistId' | 'id'>,
        songs: TrackWrite[],
        finder: ArtistFinder,
    ) {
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
                    await finder.all(song.artists, [artistId]),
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
