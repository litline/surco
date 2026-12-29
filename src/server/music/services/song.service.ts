import { inject, injectable } from 'inversify';
import { createHash } from 'node:crypto';

import { Filters, SearchResults, Song, SongFilter, SongOrder, SongPage, Songs, ViewDetail } from '../../../package';

import { keyOf } from '../../../music/key-of.function';
import { labelOf } from '../../../music/label-of.function';
import { CatalogTokens } from '../../catalog/catalog.tokens';
import { artistColumns } from '../../catalog/functions/artist-columns.function';
import { songRule } from '../../catalog/functions/song-rule.function';
import { wantedArtists } from '../../catalog/functions/wanted-artists.function';
import { IArtistTagService } from '../../catalog/interfaces/services.interface';
import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { IN_RECORD, RANKED, rankingOf } from '../consts/rankings.const';
import { artistWords, SEEN_TRACKS, SONG_COLUMNS, TRACK_SEEN } from '../consts/seen.const';
import { searchKey, searchWords } from '../functions/search-words.function';
import { filesOf, isEverything } from '../functions/view-sizes.function';
import { IArtistService, IMemoryService, IMusicService, ISongService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

/** More than a day of music. Whoever has more can filter it better */
const MOST = 500;
/** Artists to filter by, for what somebody has written */
const SUGGESTED = 20;
/** Of each thing, when something is looked for */
const FOUND = 30;

interface IFound {
    ids: string[];
    /** There are others after them */
    more: boolean;
}

/** The rankings have their own */
const ORDERS: Partial<Record<SongOrder, string>> = {
    published: IN_RECORD,
    released: `released desc nulls last, ${IN_RECORD}`,
    title: 'tracks.search, file_id',
    plays: `(select coalesce(sum(times), 0) from plays where plays.file_id = tracks.file_id) desc, ${IN_RECORD}`,
};

/** Vitral says which songs there are, with its folders and its tags, and here is how they are shown and in which order */
@injectable()
export class SongService implements ISongService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: Pick<IVitralService, 'filesIn' | 'search'>,
        @inject(MusicTokens.IMusicService) private readonly musicService: Pick<IMusicService, 'albums'>,
        @inject(MusicTokens.IArtistService) private readonly artistService: Pick<IArtistService, 'all'>,
        @inject(MusicTokens.IMemoryService) private readonly memory: Pick<IMemoryService, 'of'>,
        @inject(CatalogTokens.IArtistTagService) private readonly artistTags: IArtistTagService,
    ) {}

    public async songs(filter: SongFilter, order: SongOrder = 'published', page?: SongPage): Promise<Songs> {
        // Whatever was pressed first, it is the same
        const words = Object.entries(filter)
            .map(([kind, some]) => [kind, Array.isArray(some) ? [...some].sort() : some] as const)
            .sort(([one], [other]) => one.localeCompare(other));

        const { ids, more } = await this.memory.of(`songs ${order} ${JSON.stringify(words)}`, () =>
            this.findSongs(filter, order),
        );

        if (!page) {
            return { songs: await this.shown(ids), more };
        }

        const { offset = 0, limit = MOST } = page;

        return { songs: await this.shown(ids.slice(offset, offset + limit)), total: ids.length, more };
    }

    public view(id: string) {
        return this.memory.of(`view ${id}`, () => this.findView(id));
    }

    public filters() {
        return this.memory.of('filters', () => this.findFilters());
    }

    public async artistsLike(text: string) {
        const wanted = keyOf(text);
        const known = await this.memory.of('artist keys', async () =>
            (await this.filters()).artists.map((artist) => ({
                artist,
                keys: [labelOf(artist), ...(artist.names ?? []), ...(artist.also ?? [])].map(keyOf),
            })),
        );

        return known
            .filter(({ keys }) => keys.some((key) => key.includes(wanted)))
            .slice(0, SUGGESTED)
            .map(({ artist }) => artist);
    }

    public async artistsOf(ids: string[]) {
        return (await this.filters()).artists.filter(({ id }) => ids.includes(id));
    }

    public search(text: string) {
        return this.memory.of(`search ${searchKey(text)}`, () => this.find(text));
    }

    private async findSongs(filter: SongFilter, order: SongOrder): Promise<IFound> {
        const artists = await wantedArtists(this.database, filter);

        // Nobody knows one of them: nothing is of all of them
        if (!artists) {
            return { ids: [], more: false };
        }

        await this.artistTags.settle();

        // Vitral says the last ones first. In any other order, the first one can be the last one that it says
        const ids = isEverything(filter)
            ? null
            : await this.vitral.search(songRule(filter, artists), order !== 'published');

        return this.inOrder(ids, order);
    }

    private async findView(id: string): Promise<ViewDetail> {
        const [row] = await this.database.query<{
            name: string;
            text: string;
            coverId: string | null;
            folder: string;
            filter: SongFilter;
            order: SongOrder;
            limit: number;
        }>(
            `select name, text, cover_id as "coverId", folder_id as folder, filter, sort as order, top as "limit"
             from views where id = $1`,
            [id],
        );

        if (!row) {
            throw notFound('View');
        }

        const { name, text, coverId, order, limit } = row;
        const ids = await filesOf(this.vitral, row);
        const found = await this.inOrder(ids, order, limit);
        const songs = await this.shown(found.ids);
        const tracks = ids && !limit && !rankingOf(order, limit) ? ids.length : songs.length;

        return withoutNulls({ id, name, text: text || null, coverId, tracks, songs, more: found.more });
    }

    public async available(ids: string[]) {
        const songs = await this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS} where file_id = any($1::uuid[]) and ${TRACK_SEEN}`,
            [ids],
        );

        return songs.map((song) => withoutNulls(song));
    }

    private async findFilters(): Promise<Filters> {
        // Every song is looked at once, and not once for each kind of word
        const [artists, [words]] = await Promise.all([
            this.database.query<{ id: string; name: string; detail: string | null; names: string[]; also: string[] }>(
                `with heard as materialized (
                    select id, name, detail, search, person_id from artists where id in (
                        select unnest(array_append(artists, artist_id)) from ${SEEN_TRACKS} where ${TRACK_SEEN}
                    )
                 )
                 select ${artistColumns('heard')},
                    array(select name from artist_names where artist_id = heard.id order by search) as names,
                    array(select name from heard as other
                        where heard.person_id is not null and person_id = heard.person_id and id <> heard.id
                        order by search, id) as also
                 from heard order by search, detail, id`,
            ),
            this.database.query<Omit<Filters, 'artists'>>(
                `with seen as materialized (
                    select albums.type, genres, year / 10 * 10 as decade, moods, tags from ${SEEN_TRACKS}
                    where ${TRACK_SEEN}
                 )
                 select array(select distinct type from seen order by 1) as types,
                    array(select distinct unnest(genres) from seen order by 1) as genres,
                    array(select distinct decade from seen where decade is not null order by 1) as decades,
                    array(select distinct unnest(moods) from seen order by 1) as moods,
                    array(select distinct unnest(tags) from seen order by 1) as tags`,
            ),
        ]);

        return {
            artists: artists.map(({ id, name, detail, names, also }) => ({
                ...{ id, name },
                ...(detail && { detail }),
                ...(names.length && { names }),
                ...(also.length && { also }),
            })),
            ...words,
        };
    }

    private async find(text: string): Promise<SearchResults> {
        const words = searchWords(text);

        if (!words.length) {
            return { artists: [], albums: [], songs: [] };
        }

        const [artists, albums, found, songs] = await Promise.all([
            this.artistService.all(words),
            this.musicService.albums(),
            this.database.query<{ id: string }>(
                `select albums.id from albums join artists on artists.id = artist_id
                 where albums.search || ' ' || ${artistWords('artists')} like all($1::text[])`,
                [words],
            ),
            // With the name of the artist, or of the record, it is found better. But the title has to have something of it
            this.database.query<Song>(
                `select ${SONG_COLUMNS} from ${SEEN_TRACKS}
                 where ${TRACK_SEEN} and tracks.search like any($1::text[])
                    and concat_ws(' ', tracks.search, albums.search,
                        (select string_agg(${artistWords('artists')}, ' ') from artists where id = any(tracks.artists))) like all($1::text[])
                 order by starts_with(tracks.search, $2) desc, tracks.search, file_id limit $3`,
                [words, searchKey(text), FOUND],
            ),
        ]);
        const ids = new Set(found.map(({ id }) => id));

        return {
            artists: artists.slice(0, FOUND),
            albums: albums.filter(({ id }) => ids.has(id)).slice(0, FOUND),
            songs: songs.map((song) => withoutNulls(song)),
        };
    }

    /** Which ones are first. Without ids, of everything that is published */
    private async inOrder(ids: string[] | null, order: SongOrder, limit = 0): Promise<IFound> {
        const ranking = rankingOf(order, limit);
        const songs = await this.database.query<{ id: string }>(
            `select file_id as id from ${SEEN_TRACKS} ${ranking ? `join (${ranking}) as ranking using (file_id)` : ''}
             where ($1::uuid[] is null or file_id = any($1::uuid[])) and ${TRACK_SEEN}
             order by ${ranking ? RANKED : ORDERS[order]} limit $2`,
            // With a limit of its own, the others are not missing
            [ids, limit || MOST + 1],
        );

        return { ids: songs.slice(0, MOST).map(({ id }) => id), more: songs.length > MOST };
    }

    /** How they are shown. What is remembered goes by which ones they are: they may come from before a change */
    private shown(ids: string[]) {
        const which = createHash('sha256').update(ids.join()).digest('base64');

        return this.memory.of(`shown ${which}`, async () => {
            const songs = await this.database.query<Song>(
                `select ${SONG_COLUMNS}
                 from ${SEEN_TRACKS} join unnest($1::uuid[]) with ordinality as wanted (song, place) on song = file_id
                 where ${TRACK_SEEN} order by place`,
                [ids],
            );

            return songs.map((song) => withoutNulls(song));
        });
    }
}
