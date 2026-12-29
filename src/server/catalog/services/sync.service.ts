import { inject, injectable } from 'inversify';

import { AlbumState, AlbumType } from '../../../package';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { HTTPError } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import {
    albumTags,
    artistFolder as artistFolderName,
    artistTag,
    folderName,
    ITaggedAlbum,
    ITaggedTrack,
    trackTags,
} from '../functions/track-tags.function';
import { weekOf } from '../functions/week-of.function';
import { CatalogTokens } from '../catalog.tokens';
import { IArtistTagService, ISyncService } from '../interfaces/services.interface';

/** Minutes until the next try: each one waits twice the one before, up to a day */
const WAIT = 1;
const LONGEST_WAIT = 24 * 60;

interface IAlbumRow {
    artistId: string;
    artist: string;
    artistFolder: string | null;
    title: string;
    label: string;
    type: AlbumType;
    released: string | null;
    folder: string | null;
    cover: string | null;
    state: AlbumState;
    next: AlbumState | null;
    dirty: number;
    trashedAt: Date | null;
}

type TrackRow = Omit<ITaggedTrack, 'artists'> & {
    id: string;
    title: string;
    artists: string[];
    written: number[];
    dirty: number;
};

/**
 * A change is many calls to Vitral, and any of them can fail. So what is wanted is written here first, and this repeats
 * the calls that are left until both are equal. `published` is the last one, for the whole record at once
 */
@injectable()
export class SyncService implements ISyncService {
    private readonly running = new Map<string, Promise<void>>();

    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: IVitralService,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
        @inject(CatalogTokens.IArtistTagService) private readonly artistTags: IArtistTagService,
    ) {}

    /** One at a time for each record */
    public run(albumId: string) {
        const turn = (this.running.get(albumId) ?? Promise.resolve()).then(() => this.attempt(albumId));

        this.running.set(albumId, turn);

        return turn.finally(() => {
            if (this.running.get(albumId) === turn) {
                this.running.delete(albumId);
            }
        });
    }

    public async retry() {
        const rows = await this.database.query<{ id: string }>(
            `select id from albums where next_attempt_at <= now() and (dirty > 0 or next_state is not null or exists (
                select from tracks join files on files.id = file_id
                where album_id = albums.id and tracks.dirty > 0 and arrived_at is not null and trashed_at is null
                    and missing_at is null
             )) order by next_attempt_at limit 100`,
        );

        for (const { id } of rows) {
            await this.run(id);
        }
    }

    public async hide(ids: string[]) {
        if (!ids.length) {
            return;
        }

        const remove = [...(await this.publishedTags())];

        await this.vitral.change(ids, { remove });
        await this.database.query(
            `with removed as (
                update files set tag_ids = array(select unnest(tag_ids) except select unnest($2::int[]))
                where id = any($1::uuid[])
             ) update tracks set published = false where file_id = any($1::uuid[])`,
            [ids, remove],
        );
    }

    private async attempt(id: string) {
        const row = await this.find(id);

        if (!row) {
            return;
        }

        try {
            await this.artistTags.settle();
            await (row.next === 'trashed' ? this.throwAway(id, row) : this.write(id, row));
            await this.database.query(
                `update albums set dirty = case when dirty = $2 then 0 else dirty end, attempts = 0, error = null,
                    next_attempt_at = now()
                 where id = $1`,
                [id, row.dirty],
            );
        } catch (error) {
            this.loggerService.warn('Record not written in Vitral', { album: id, error });
            await this.database.query(
                `update albums set attempts = attempts + 1, error = $2,
                    next_attempt_at = now() + make_interval(mins => least($3 * 2 ^ least(attempts, 20), $4)::int)
                 where id = $1`,
                [id, error instanceof HTTPError ? error.reason : 'Something is broken in Surco', WAIT, LONGEST_WAIT],
            );
        }
    }

    private async find(id: string) {
        const [row] = await this.database.query<IAlbumRow>(
            `select artist_id as "artistId", artists.name as artist, artists.folder_id as "artistFolder", title, label,
                type, released, albums.folder_id as folder, cover_id as cover, state, next_state as next, dirty,
                trashed_at as "trashedAt"
             from albums join artists on artists.id = artist_id where albums.id = $1`,
            [id],
        );

        return row;
    }

    private async write(id: string, row: IAlbumRow) {
        const { state, next, trashedAt } = row;

        // In the trash there is nothing to write
        if (state === 'trashed' && !next) {
            return;
        }

        if (state === 'trashed') {
            await this.recover(id, trashedAt!);
        }

        const album: ITaggedAlbum = {
            artist: { id: row.artistId, name: row.artist },
            label: { id, name: row.label },
            type: row.type,
            released: row.released,
        };

        if (row.dirty || !row.folder) {
            await this.writeFolders(id, album, row);
        }

        await this.writeTracks(id, album);
        await this.writeCover(row.cover, album);

        if (next === 'withdrawn' || next === 'draft') {
            await this.hide(await this.ids(id, 'tracks.published'));
        } else {
            await this.hide(await this.ids(id, 'tracks.published and withdrawn'));
        }

        if (next === 'published') {
            // Listeners never find half a record: the last song that arrives comes back here
            if ((await this.ids(id, 'arrived_at is null and missing_at is null')).length) {
                return;
            }

            await this.publish(id);
        }

        if (next) {
            await this.database.query(
                `update albums set state = $2, next_state = null, trashed_at = null,
                    published_at = case when $2 = 'published' then coalesce(published_at, now()) else published_at end
                 where id = $1 and next_state = $2`,
                [id, next],
            );
        }
    }

    private async writeFolders(id: string, album: ITaggedAlbum, { artistFolder, folder }: IAlbumRow) {
        const catalog = await this.vitral.folder({
            name: 'Catálogo',
            rule: { all: [['kind:audio'], ['published']] },
        });
        await this.vitral.folder({ name: 'Borradores', rule: { all: [['kind:audio']], none: ['published'] } });
        await this.vitral.folder({ name: 'Carátulas', rule: { all: [['kind:cover']] } });

        const [ofArtist, ofAlbum] = albumTags(album);
        const parentId = await this.vitral.folder({
            id: artistFolder,
            name: artistFolderName(album.artist),
            parentId: catalog,
            // Everything where it plays, also in the records of others
            rule: { all: [[ofArtist, artistTag('artist', album.artist)]] },
        });
        await this.database.query('update artists set folder_id = $2 where id = $1', [album.artist.id, parentId]);

        const made = await this.vitral.folder({
            id: folder,
            name: folderName(album.label),
            parentId,
            rule: { all: [[ofArtist], [ofAlbum]] },
        });
        await this.database.query('update albums set folder_id = $2 where id = $1', [id, made]);
    }

    private async writeTracks(id: string, album: ITaggedAlbum) {
        const tracks = await this.database.query<TrackRow>(
            `select file_id as id, title, artists, disc, track, year, genres, moods, tags, tag_ids as written,
                tracks.dirty
             from tracks join files on files.id = file_id
             where album_id = $1 and tracks.dirty > 0 and arrived_at is not null and trashed_at is null
                and missing_at is null
             order by disc, track`,
            [id],
        );

        if (!tracks.length) {
            return;
        }

        const people = await this.database.query<{ id: string; name: string }>(
            'select id, name from artists where id = any($1::uuid[])',
            [tracks.flatMap(({ artists }) => artists)],
        );
        const names = new Map(people.map((one) => [one.id, one]));
        const kept = await this.publishedTags();

        for (const { id: file, title, written, dirty, artists, ...track } of tracks) {
            const wanted = await this.vitral.tags(
                trackTags(album, { ...track, artists: artists.map((artist) => names.get(artist)!) }),
            );
            // Whether it is published is not changed here
            const all = [...wanted, ...written.filter((tag) => kept.has(tag))];

            await this.tag(file, title, written, all);
            await this.database.query('update tracks set dirty = 0 where file_id = $1 and dirty = $2', [file, dirty]);
        }
    }

    private async writeCover(cover: string | null, album: ITaggedAlbum) {
        const [original] = await this.database.query<{ file: string; name: string; written: number[]; dirty: number }>(
            `select file_id as file, name, tag_ids as written, dirty from covers join files on files.id = file_id
             where covers.id = $1 and arrived_at is not null and trashed_at is null and missing_at is null`,
            [cover],
        );

        if (original) {
            const wanted = await this.vitral.tags(['kind:cover', ...albumTags(album)]);

            if (original.dirty || wanted.some((tag) => !original.written.includes(tag))) {
                await this.tag(original.file, original.name, original.written, wanted);
                await this.database.query('update covers set dirty = 0 where id = $1 and dirty = $2', [
                    cover,
                    original.dirty,
                ]);
            }
        }
    }

    /** What it may have is written before, in case nothing after it is */
    private async tag(id: string, name: string, before: number[], after: number[]) {
        const save = (tags: number[]) =>
            this.database.query('update files set tag_ids = $2 where id = $1', [id, [...new Set(tags)]]);

        await save([...before, ...after]);
        await this.vitral.change([id], { name, add: after, remove: before.filter((tag) => !after.includes(tag)) });
        await save(after);
    }

    private async publish(id: string) {
        const ids = await this.ids(
            id,
            `not tracks.published and not withdrawn and tracks.dirty = 0 and arrived_at is not null
                and trashed_at is null and missing_at is null`,
        );

        if (ids.length) {
            const add = await this.vitral.tags(['published', weekOf(new Date())]);

            await this.vitral.change(ids, { add });
            await this.database.query(
                `with added as (update files set tag_ids = tag_ids || $2::int[] where id = any($1::uuid[]))
                 update tracks set published = true where file_id = any($1::uuid[])`,
                [ids, add],
            );
        }
    }

    /** The only ones that say that a song can be seen */
    private async publishedTags() {
        const [published] = await this.vitral.tags(['published']);

        return new Set([published, ...(await this.vitral.tagsLike('week:')).keys()]);
    }

    private async throwAway(id: string, { cover, folder }: IAlbumRow) {
        // What was still arriving is not of any use
        for (const file of await this.ids(id, 'arrived_at is null')) {
            await this.vitral.cancelUpload(file);
            await this.database.query('delete from files where id = $1', [file]);
        }

        // Whoever takes it out of there finds it hidden
        await this.hide(await this.ids(id, 'tracks.published and trashed_at is null'));

        const [{ now }] = await this.database.query<{ now: Date }>('select now()');
        const files = await this.database.query<{ id: string }>(
            `select id from files where arrived_at is not null and trashed_at is null and missing_at is null
                and (id in (select file_id from tracks where album_id = $1)
                    or id = (select file_id from covers where id = $2))`,
            [id, cover],
        );
        const ids = files.map((file) => file.id);

        await this.vitral.trash(ids);

        if (folder) {
            await this.vitral.deleteFolder(folder);
        }

        await this.database.transaction(async (transaction) => {
            // The same moment for all of them: what was in the trash before is not of this
            await transaction.query('update files set trashed_at = $2 where id = any($1::uuid[])', [ids, now]);
            await transaction.query(
                `update albums set state = 'trashed', next_state = null, folder_id = null, trashed_at = $2
                 where id = $1 and next_state = 'trashed'`,
                [id, now],
            );
        });
    }

    private async recover(id: string, trashedAt: Date) {
        const files = await this.database.query<{ id: string }>(
            `select files.id from files where trashed_at = $2 and (id in (select file_id from tracks where album_id = $1)
                or id in (select file_id from covers join albums on cover_id = covers.id where albums.id = $1))`,
            [id, trashedAt],
        );
        const ids = files.map((file) => file.id);

        await this.vitral.restore(ids);
        await this.database.transaction(async (transaction) => {
            await transaction.query('update files set trashed_at = null where id = any($1::uuid[])', [ids]);
            // Some of its tags may have been cleaned meanwhile
            await transaction.query('update tracks set dirty = dirty + 1 where file_id = any($1::uuid[])', [ids]);
            await transaction.query('update covers set dirty = dirty + 1 where file_id = any($1::uuid[])', [ids]);
        });
    }

    private async ids(albumId: string, condition: string) {
        const rows = await this.database.query<{ id: string }>(
            `select file_id as id from tracks join files on files.id = file_id where album_id = $1 and ${condition}`,
            [albumId],
        );

        return rows.map(({ id }) => id);
    }
}
