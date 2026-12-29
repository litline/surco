import { inject, injectable } from 'inversify';
import { createHash } from 'node:crypto';

import { Artist, ArtistDetail, ArtistHighlights, ArtistPage, ArtistSummary, Song } from '../../../package';

import { artistColumns } from '../../catalog/functions/artist-columns.function';
import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { ITasteService } from '../../taste/interfaces/taste.service.interface';
import { TasteTokens } from '../../taste/taste.tokens';

import { ARTIST_RANKINGS, IN_RECORD, LISTENERS, MOST_HEARD, PLAYED, RANKED } from '../consts/rankings.const';
import {
    artistSeen,
    artistWords,
    ITS_TRACKS,
    SEEN_TRACKS,
    SONG_COLUMNS,
    THEIR_TRACKS,
    TRACK_SEEN,
} from '../consts/seen.const';
import { IArtistService, IMemoryService, IMusicService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

/** Whoever has played with so many people does not need all of them */
const COMPANY = 30;
/** How many there are in a row */
const ROW = 20;
/** With fewer artists, a ranking says nothing yet */
const ENOUGH = 5;
/** Songs to begin with */
const TOP = 10;
/** Of an artist, the ones that somebody has to listen to for them to be the popular ones. Or all, if it has fewer */
const HEARD = 5;
const PAGE = 100;

type Kin = 'also' | 'groups' | 'members';

@injectable()
export class ArtistService implements IArtistService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(MusicTokens.IMusicService) private readonly musicService: Pick<IMusicService, 'albums'>,
        @inject(MusicTokens.IMemoryService) private readonly memory: Pick<IMemoryService, 'of'>,
        @inject(TasteTokens.ITasteService) private readonly taste: Pick<ITasteService, 'map'>,
    ) {}

    public all() {
        return this.memory.of('artists', () => this.count());
    }

    public page({ limit = PAGE, after }: ArtistPage) {
        // Each part begins where the one before ended: PostgreSQL does not go over all the ones before
        const place = ['search', 'detail', 'id'].map((column) => `(select ${column} from artists where id = $2)`);

        return this.memory.of(`artists ${limit} ${after}`, async () =>
            this.summaries(
                await this.database.query<{ id: string }>(
                    `select id from artists where ${artistSeen('artists')}
                        ${after ? `and (search, detail, id) > (${place.join()})` : ''}
                     order by search, detail, id limit $1`,
                    after ? [limit, after] : [limit],
                ),
            ),
        );
    }

    public async like(words: string[], limit: number) {
        const own = `${artistWords('artists')} like all($1::text[])`;
        // Who looks for one finds the others that are the same person, behind
        const named = await this.database.query<{ id: string }>(
            `select id from artists where ${own} or exists (select from artists as other
                where other.person_id = artists.person_id and ${artistWords('other')} like all($1::text[]))
             order by ${own} desc, search, detail, id`,
            [words],
        );
        const found: ArtistSummary[] = [];

        // Some of them may have nothing to listen to. One letter is in thousands, and only the first ones are looked at
        for (let next = 0; next < named.length && found.length < limit; next += limit) {
            found.push(...(await this.summaries(named.slice(next, next + limit))));
        }

        return found.slice(0, limit);
    }

    public some(ids: string[]) {
        const which = createHash('sha256').update(ids.join()).digest('base64');

        return this.memory.of(`some artists ${which}`, () => this.summaries(ids.map((id) => ({ id }))));
    }

    public async highlights(userId: string): Promise<ArtistHighlights> {
        const [everybody, mine] = await Promise.all([
            this.memory.of('artist highlights', () => this.findHighlights()),
            this.database.query<{ id: string }>(
                `select artist as id from ${PLAYED} where user_id = $1 and day > current_date - 90
                 group by artist order by sum(times) desc, max(last_at) desc, artist limit $2`,
                [userId, ROW],
            ),
        ]);

        return { yours: await this.summaries(mine), ...everybody };
    }

    public one(id: string) {
        return this.memory.of(`artist ${id}`, () => this.findOne(id));
    }

    private async findHighlights(): Promise<Omit<ArtistHighlights, 'yours'>> {
        const ranking = async (sql: string) => {
            const found = await this.summaries(await this.database.query<{ id: string }>(sql, [ROW]));

            return found.length < ENOUGH ? [] : found;
        };
        const [rising, popular, albums] = await Promise.all([
            ranking(ARTIST_RANKINGS.rising),
            ranking(ARTIST_RANKINGS.popular),
            this.musicService.albums(),
        ]);
        // The last records are the first ones
        const fresh = [...new Set(albums.map(({ artist }) => artist.id))].slice(0, ROW);

        return { rising, popular, fresh: await this.summaries(fresh.map((id) => ({ id }))) };
    }

    private async findOne(asked: string): Promise<ArtistDetail> {
        // It may have become another one
        const [now] = await this.database.query<{ id: string }>(
            'select artist_id as id from former_artists where id = $1',
            [asked],
        );
        const id = now?.id ?? asked;
        const [[artist], names, kin, company, appearances, albums, map, [{ listeners }]] = await Promise.all([
            this.summaries([{ id }]),
            this.database.query<{ name: string }>('select name from artist_names where artist_id = $1 order by search', [id]),
            this.database.query<{ id: string; kind: Kin }>(
                `select id, kind from (
                    select id, 'also' as kind from artists
                        where id <> $1 and person_id = (select person_id from artists where id = $1)
                    union all select group_id, 'groups' from memberships where member_id = $1
                    union all select member_id, 'members' from memberships where group_id = $1
                 ) as kin join artists using (id) order by search, detail, id`,
                [id],
            ),
            this.database.query<Artist>(
                `with ${ITS_TRACKS} select ${artistColumns('artists')}
                 from (select unnest(artists) as id from ${SEEN_TRACKS} where artists @> array[$1::uuid] and ${TRACK_SEEN})
                    as playing join artists using (id)
                 where id <> $1 group by artists.id order by count(*) desc, name limit $2`,
                [id, COMPANY],
            ),
            this.database.query<{ id: string }>(
                `with ${ITS_TRACKS} select distinct album_id as id from ${SEEN_TRACKS}
                 where artists @> array[$1::uuid] and artist_id <> $1 and ${TRACK_SEEN}`,
                [id],
            ),
            this.musicService.albums(),
            this.taste.map(),
            this.database.query<{ listeners: number | null }>(LISTENERS, [id]),
        ]);

        if (!artist) {
            throw notFound('Artist');
        }

        const family = new Set([id, ...kin.map((one) => one.id)]);
        const near = [...(map.near.get(id)?.keys() ?? [])].filter((one) => !family.has(one)).slice(0, ROW);
        const [top, known, similar] = await Promise.all([
            this.findTop(artist),
            this.summaries(kin),
            this.summaries(near.map((one) => ({ id: one }))),
        ]);
        const kinOf = (wanted: Kin) =>
            kin.flatMap((one) => (one.kind === wanted ? (known.find((other) => other.id === one.id) ?? []) : []));

        const others = new Set(appearances.map((album) => album.id));
        // A year alone goes before any day of it, and without a date, the last one
        const sorted = [...albums].sort((one, other) => (other.released ?? '').localeCompare(one.released ?? ''));

        const recordsOf = (owner: string) => sorted.filter((album) => album.artist.id === owner);

        return {
            ...artist,
            ...(listeners && { listeners }),
            top,
            names: names.map(({ name }) => name),
            also: kinOf('also').map((other) => ({ ...other, records: recordsOf(other.id) })),
            groups: kinOf('groups'),
            members: kinOf('members'),
            records: recordsOf(id),
            appearsOn: sorted.filter((album) => others.has(album.id)),
            with: company.map(withoutNulls),
            similar,
        };
    }

    /** What more people listen to. While they are few, the first songs of each record, its own ones before */
    private async findTop({ id, tracks }: ArtistSummary): Promise<ArtistDetail['top']> {
        const heard = await this.database.query<Song>(
            `with ${ITS_TRACKS}
             select ${SONG_COLUMNS} from ${SEEN_TRACKS} join (${MOST_HEARD}) as ranking using (file_id)
             where ${TRACK_SEEN} order by ${RANKED} limit $2`,
            [id, TOP],
        );
        const popular = heard.length >= Math.min(HEARD, tracks);
        const songs = popular
            ? heard
            : await this.database.query<Song>(
                  `with ${ITS_TRACKS} select ${SONG_COLUMNS} from ${SEEN_TRACKS} where ${TRACK_SEEN}
                   order by artist_id = $1 desc, row_number() over (partition by albums.id order by disc, track nulls last, tracks.title, file_id),
                    released desc nulls last, ${IN_RECORD} limit $2`,
                  [id, TOP],
              );

        return { popular, songs: songs.map((song) => withoutNulls(song)) };
    }

    /** Only of these ones, in the same order, and without the ones that have nothing to listen to */
    private async summaries(wanted: { id: string }[]): Promise<ArtistSummary[]> {
        if (!wanted.length) {
            return [];
        }

        const rows = await this.database.query<ArtistSummary>(
            `with ${THEIR_TRACKS}, heard as (
                select artist, count(distinct file_id)::int as tracks,
                    (count(distinct album_id) filter (where own))::int as albums
                from ${SEEN_TRACKS} where ${TRACK_SEEN} group by artist
             )
             select ${artistColumns('artists')}, photo_id as "photoId", heard.tracks, heard.albums
             from unnest($1::uuid[]) with ordinality as wanted (id, place) join artists using (id)
             join heard on artist = artists.id order by place`,
            [wanted.map(({ id }) => id)],
        );

        return rows.map(withoutNulls);
    }

    /** Of each song, whoever plays in it and whoever the record is of. It looks at all of them */
    private async count(): Promise<ArtistSummary[]> {
        const rows = await this.database.query<ArtistSummary>(
            `select ${artistColumns('artists')}, photo_id as "photoId", count(distinct file)::int as tracks,
                (count(distinct album) filter (where owner = artists.id))::int as albums
             from (
                select unnest(array_append(artists, artist_id)) as artist, file_id as file, album_id as album,
                    artist_id as owner
                from ${SEEN_TRACKS} where ${TRACK_SEEN}
             ) as playing join artists on artists.id = artist
             group by artists.id order by artists.search, artists.detail, artists.id`,
        );

        return rows.map(withoutNulls);
    }
}
