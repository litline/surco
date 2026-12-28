import { inject, injectable } from 'inversify';

import { Artist, ArtistDetail, ArtistSummary } from '../../../package';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { SEEN_TRACKS, TRACK_SEEN } from '../consts/seen.const';
import { IArtistService, IMusicService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

/** Whoever has played with so many people does not need all of them */
const COMPANY = 30;

@injectable()
export class ArtistService implements IArtistService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(MusicTokens.IMusicService) private readonly musicService: Pick<IMusicService, 'albums'>,
    ) {}

    public all(words: string[] = []) {
        return this.find('artists.search like all($1::text[])', words);
    }

    public async one(id: string): Promise<ArtistDetail> {
        const [[artist], company, appearances, albums] = await Promise.all([
            this.find('artists.id = any($1::uuid[])', [id]),
            this.database.query<Artist>(
                `select artists.id, name
                 from (select unnest(artists) as id from ${SEEN_TRACKS} where artists @> array[$1::uuid] and ${TRACK_SEEN})
                    as playing join artists using (id)
                 where id <> $1 group by artists.id, name order by count(*) desc, name limit $2`,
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

        return {
            ...artist,
            records: sorted.filter((album) => album.artist.id === id),
            appearsOn: sorted.filter((album) => others.has(album.id)),
            with: company,
        };
    }

    /** Of each song, whoever plays in it and whoever the record is of */
    private async find(condition: string, param: string[]): Promise<ArtistSummary[]> {
        const rows = await this.database.query<Omit<ArtistSummary, 'photoId'> & { photoId: string | null }>(
            `select artists.id, name, photo_id as "photoId", count(distinct file)::int as tracks,
                (count(distinct album) filter (where owner = artists.id))::int as albums
             from (
                select unnest(array_append(artists, artist_id)) as artist, file_id as file, album_id as album,
                    artist_id as owner
                from ${SEEN_TRACKS} where ${TRACK_SEEN}
             ) as playing join artists on artists.id = artist
             where ${condition} group by artists.id order by artists.search, artists.id`,
            [param],
        );

        return rows.map((row) => withoutNulls(row));
    }
}
