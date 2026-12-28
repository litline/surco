import { inject, injectable } from 'inversify';

import { AlbumType, Song, SongFilter, SongOrder, ViewDetail } from '../../../package';

import { songRule } from '../../catalog/functions/song-rule.function';
import { wantedArtists } from '../../catalog/functions/wanted-artists.function';
import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { IN_RECORD, RANKED, rankingOf } from '../consts/rankings.const';
import { artistWords, SEEN_TRACKS, SONG_COLUMNS, TRACK_SEEN } from '../consts/seen.const';
import { searchKey, searchWords } from '../functions/search-words.function';
import { filesOf, isEverything } from '../functions/view-sizes.function';
import { IArtistService, IMusicService, ISongService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

/** More than a day of music. Whoever has more can filter it better */
const MOST = 500;
/** Of each thing, when something is looked for */
const FOUND = 30;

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
    ) {}

    public async songs(filter: SongFilter, order: SongOrder = 'published') {
        const artists = await wantedArtists(this.database, filter);

        // Nobody knows one of them: nothing is of all of them
        if (!artists) {
            return { songs: [], more: false };
        }

        const ranked = !!rankingOf(order);

        // The first one of a ranking can be the last one that Vitral says
        const ids =
            ranked && isEverything(filter) ? null : await this.vitral.search(songRule(filter, artists), ranked);

        return this.show(ids, order);
    }

    public async view(id: string): Promise<ViewDetail> {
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
        const shown = await this.show(ids, order, limit);
        const tracks = ids && !limit && !rankingOf(order, limit) ? ids.length : shown.songs.length;

        return withoutNulls({ id, name, text: text || null, coverId, tracks, ...shown });
    }

    public async available(ids: string[]) {
        const songs = await this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS} where file_id = any($1::uuid[]) and ${TRACK_SEEN}`,
            [ids],
        );

        return songs.map((song) => withoutNulls(song));
    }

    public async filters() {
        const words = async <T>(sql: string) =>
            (
                await this.database.query<{ word: T }>(
                    `select distinct ${sql} as word from ${SEEN_TRACKS} where ${TRACK_SEEN} order by word`,
                )
            ).map(({ word }) => word);
        const [artists, called, types, genres, decades, moods, tags] = await Promise.all([
            this.artistService.all(),
            this.database.query<{ id: string; person: string | null; names: string[] }>(
                `select id, person_id as person,
                    array(select name from artist_names where artist_id = artists.id order by search) as names
                 from artists`,
            ),
            words<AlbumType>('albums.type'),
            words<string>('unnest(genres)'),
            words<number | null>('year / 10 * 10'),
            words<string>('unnest(moods)'),
            words<string>('unnest(tags)'),
        ]);

        const seen = new Map(called.map((one) => [one.id, one]));

        return {
            artists: artists.map(({ id, name }) => {
                const { names = [], person } = seen.get(id) ?? {};
                const also = artists.filter((other) => person && other.id !== id && seen.get(other.id)?.person === person);

                return {
                    ...{ id, name },
                    ...(names.length && { names }),
                    ...(also.length && { also: also.map((other) => other.name) }),
                };
            }),
            types,
            genres,
            decades: decades.filter((decade) => decade !== null),
            moods,
            tags,
        };
    }

    public async search(text: string) {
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

    /** Without ids, of everything that is published */
    private async show(ids: string[] | null, order: SongOrder, limit = 0) {
        const ranking = rankingOf(order, limit);
        const songs = await this.database.query<Song>(
            `select ${SONG_COLUMNS} from ${SEEN_TRACKS} ${ranking ? `join (${ranking}) as ranking using (file_id)` : ''}
             where ($1::uuid[] is null or file_id = any($1::uuid[])) and ${TRACK_SEEN}
             order by ${ranking ? RANKED : ORDERS[order]} limit $2`,
            // With a limit of its own, the others are not missing
            [ids, limit || MOST + 1],
        );

        return { songs: songs.slice(0, MOST).map((song) => withoutNulls(song)), more: songs.length > MOST };
    }
}
