import { inject, injectable } from 'inversify';

import { Artist, ArtistDetail, ArtistSummary } from '../../../package';

import { artistColumns } from '../../catalog/functions/artist-columns.function';
import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { artistWords, SEEN_TRACKS, TRACK_SEEN } from '../consts/seen.const';
import { IArtistService, IMemoryService, IMusicService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

/** Whoever has played with so many people does not need all of them */
const COMPANY = 30;

@injectable()
export class ArtistService implements IArtistService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(MusicTokens.IMusicService) private readonly musicService: Pick<IMusicService, 'albums'>,
        @inject(MusicTokens.IMemoryService) private readonly memory: Pick<IMemoryService, 'of'>,
    ) {}

    public async all(words: string[] = []) {
        if (!words.length) {
            return [...(await this.everybody()).values()];
        }

        const own = `${artistWords('artists')} like all($1::text[])`;

        // Who looks for one finds the others that are the same person, behind
        return this.find(
            `(${own} or exists (select from artists as other
                where other.person_id = artists.person_id and ${artistWords('other')} like all($1::text[])))`,
            words,
            `${own} desc`,
        );
    }

    public one(id: string) {
        return this.memory.of(`artist ${id}`, () => this.findOne(id));
    }

    private async findOne(asked: string): Promise<ArtistDetail> {
        // It may have become another one
        const [now] = await this.database.query<{ id: string }>(
            'select artist_id as id from former_artists where id = $1',
            [asked],
        );
        const id = now?.id ?? asked;
        const [[artist], names, also, groups, members, company, appearances, albums] = await Promise.all([
            this.find('artists.id = any($1::uuid[])', [id]),
            this.database.query<{ name: string }>('select name from artist_names where artist_id = $1 order by search', [id]),
            this.find(
                `artists.id <> all($1::uuid[])
                    and person_id = (select person_id from artists as own where own.id = any($1::uuid[]))`,
                [id],
            ),
            this.find('artists.id in (select group_id from memberships where member_id = any($1::uuid[]))', [id]),
            this.find('artists.id in (select member_id from memberships where group_id = any($1::uuid[]))', [id]),
            this.database.query<Artist>(
                `select ${artistColumns('artists')}
                 from (select unnest(artists) as id from ${SEEN_TRACKS} where artists @> array[$1::uuid] and ${TRACK_SEEN})
                    as playing join artists using (id)
                 where id <> $1 group by artists.id order by count(*) desc, name limit $2`,
                [id, COMPANY],
            ),
            this.database.query<{ id: string }>(
                `select distinct album_id as id from ${SEEN_TRACKS}
                 where artists @> array[$1::uuid] and artist_id <> $1 and ${TRACK_SEEN}`,
                [id],
            ),
            this.musicService.albums(),
        ]);

        if (!artist) {
            throw notFound('Artist');
        }

        const others = new Set(appearances.map((album) => album.id));
        // A year alone goes before any day of it, and without a date, the last one
        const sorted = [...albums].sort((one, other) => (other.released ?? '').localeCompare(one.released ?? ''));

        const recordsOf = (owner: string) => sorted.filter((album) => album.artist.id === owner);

        return {
            ...artist,
            names: names.map(({ name }) => name),
            also: also.map((other) => ({ ...other, records: recordsOf(other.id) })),
            groups,
            members,
            records: recordsOf(id),
            appearsOn: sorted.filter((album) => others.has(album.id)),
            with: company.map(withoutNulls),
        };
    }

    private async find(condition: string, param: string[], first = 'artists.search'): Promise<ArtistSummary[]> {
        const [everybody, found] = await Promise.all([
            this.everybody(),
            this.database.query<{ id: string }>(
                `select id from artists where ${condition} order by ${first}, artists.search, artists.id`,
                [param],
            ),
        ]);

        return found.flatMap(({ id }) => everybody.get(id) ?? []);
    }

    private everybody() {
        return this.memory.of('artists', () => this.count());
    }

    /** Of each song, whoever plays in it and whoever the record is of. It looks at all of them */
    private async count(): Promise<Map<string, ArtistSummary>> {
        const rows = await this.database.query<Omit<ArtistSummary, 'detail' | 'photoId'> & { detail: string | null; photoId: string | null }>(
            `select ${artistColumns('artists')}, photo_id as "photoId", count(distinct file)::int as tracks,
                (count(distinct album) filter (where owner = artists.id))::int as albums
             from (
                select unnest(array_append(artists, artist_id)) as artist, file_id as file, album_id as album,
                    artist_id as owner
                from ${SEEN_TRACKS} where ${TRACK_SEEN}
             ) as playing join artists on artists.id = artist
             group by artists.id order by artists.search, artists.detail, artists.id`,
        );

        return new Map(rows.map((row) => [row.id, withoutNulls(row)]));
    }
}
