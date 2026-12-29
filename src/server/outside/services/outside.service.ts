import { inject, injectable } from 'inversify';

import { Edition, EditionQuery, Homonyms, HomonymsQuery, Suggestion } from '../../../package';

import { keyOf, looseKeyOf } from '../../../music/key-of.function';
import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { notFound, unavailable } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IMetricsService, MetricsTokens } from '../../crosscutting/metrics';
import { findArtists } from '../../catalog/functions/artist-names.function';
import { SEEN_TRACKS, TRACK_SEEN } from '../../music/consts/seen.const';

import { isSameTitle } from '../functions/same-name.function';
import { IFound, IOutsideService, ISourcesService, IWanted } from '../interfaces/outside.service.interface';
import { OutsideTokens } from '../outside.tokens';

/** Artists each time. For each one there is a question that waits for the one before */
const SOME = 5;
/** Days until the same is asked again */
const OLD = 90;
/** Songs that say who an artist is */
const SONGS = 5;
/** Songs of somebody else, for them to be of two artists. One alone can be a mistake */
const MIXED = 2;
/** Of a record, the songs that are looked for, and the ones that have to be in another one for it to be the same */
const LOOKED = 12;
const SAME = 0.5;
/** Genres that are proposed */
const GENRES = 6;
/** When one of them does not answer, it is left alone */
const REST = 10 * 60_000;
/** Who signs what is of many */
const NOBODY = ['varios artistas', 'various artists', 'varios', 'v.a.', 'va'];

/** Without `mbid`, nobody knows it */
interface IKnown {
    id: string;
    mbid: string | null;
    /** Its songs are of several */
    mixed: boolean;
}

interface IArtistRow {
    id: string;
    names: string[];
    songs: string[];
}

@injectable()
export class OutsideService implements IOutsideService {
    private restUntil = 0;

    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(OutsideTokens.ISourcesService) private readonly sources: ISourcesService,
        @inject(CommonTokens.ILoggerService) private readonly logger: Pick<ILoggerService, 'warn'>,
        @inject(MetricsTokens.IMetricsService) private readonly metrics: Pick<IMetricsService, 'count'>,
    ) {}

    public get ready() {
        return this.sources.ready;
    }

    public async learn() {
        if (!this.ready || Date.now() < this.restUntil) {
            return;
        }

        const artists = await this.unknown();

        if (!artists.length) {
            return;
        }

        const known = await this.unless(() => this.recognise(artists));

        if (known) {
            await this.keep(known);
        } else {
            this.restUntil = Date.now() + REST;
        }
    }

    public async suggest(albumId: string): Promise<Suggestion | undefined> {
        const [album] = await this.database.query<{ title: string; names: string[]; songs: IWanted[] }>(
            `select title, ${namesOf('artist_id')} as names, coalesce((
                select json_agg(json_build_object('title', tracks.title, 'artists', ${namesOf('tracks.artists[1]')}))
                from tracks where album_id = albums.id
             ), '[]') as songs from albums where id = $1`,
            [albumId],
        );

        if (!album) {
            throw notFound('Record');
        }

        if (!this.ready) {
            return undefined;
        }

        try {
            const { owner, found } = await this.recordOf(album);

            this.metrics.count('suggestions', { result: found ? 'found' : 'unknown' });

            if (!found) {
                return undefined;
            }

            const artist = found.artist?.id ?? owner;
            // Many records only have one, and what the artist does says more
            const more = artist && !isNobody(album.names) ? ((await this.sources.genresOf([artist])).get(artist) ?? []) : [];

            return {
                title: found.title,
                artist: found.artist?.name ?? album.names[0],
                ...(found.type && { type: found.type }),
                ...(found.released && { released: found.released }),
                genres: await this.asHere([...found.genres.map((genre) => [genre]), ...more]),
                url: `https://musicbrainz.org/release-group/${found.id}`,
            };
        } catch (error) {
            this.metrics.count('suggestions', { result: 'failed' });
            this.logger.warn('What is asked outside does not answer', { error });

            throw unavailable('MusicBrainz');
        }
    }

    public async compare({ title, artist, songs }: EditionQuery): Promise<Edition | undefined> {
        if (!this.ready || isNobody([artist])) {
            return undefined;
        }

        // It may be there with another of its names
        const ids = await findArtists(this.database, artist);
        const known = await this.database.query<{ names: string[] }>(
            `select ${namesOf('artists.id')} as names from artists where id = any($1::uuid[]) order by created_at, id`,
            [ids],
        );
        const names = [...new Set(known.flatMap((one) => one.names))];

        try {
            return await this.sources.edition({ title, artists: names.length ? names : [artist], songs });
        } catch (error) {
            this.logger.warn('What is asked outside does not answer', { error });

            throw unavailable('MusicBrainz');
        }
    }

    public async homonyms(records: HomonymsQuery['records']): Promise<Homonyms['others']> {
        if (!this.ready) {
            return [];
        }

        const known = await this.database.query<{ id: string; mbid: string; names: string[] }>(
            `select artists.id, mbid, ${namesOf('artists.id')} as names
             from artists join artist_links on artist_id = artists.id where mbid is not null`,
        );
        const byId = new Map(known.map((one) => [one.id, one]));
        const songs = records.flatMap(({ artistId, songs: titles }, record) => {
            const artist = byId.get(artistId);

            return artist && !isNobody(artist.names) ? titles.map((title) => ({ record, title, artists: artist.names })) : [];
        });
        const owners = await this.unless(() =>
            this.sources.ownersOf(songs.map(({ title, artists }) => ({ title, artists }))),
        );

        return records.flatMap(({ artistId }, record) => {
            const said = (owners ?? []).flatMap((owner, index) => (owner && songs[index].record === record ? owner.artist : []));
            const [other] = mostSaid(said);

            // With one song of its own it is already the one of here
            if (!other || said.includes(byId.get(artistId)!.mbid)) {
                return [];
            }

            const here = known.find(({ mbid }) => mbid === other);

            return [{ record, ...(here && { artistId: here.id }) }];
        });
    }

    /** By its songs, although its title is written in another way. Without them, by its title */
    private async recordOf({ title, names, songs }: { title: string; names: string[]; songs: IWanted[] }) {
        const looked = songs.slice(0, LOOKED);
        const owners = (await this.sources.ownersOf(looked)).flatMap((owner) => owner ?? []);
        const [release, times] = mostSaid(owners.map((one) => one.release));
        const [owner] = mostSaid(owners.map(({ artist }) => artist));
        const found = release ? await this.sources.recordOf(release) : undefined;

        // The songs of a record can also be in a compilation
        if (found && (isSameTitle(found.title, title) || (times >= 3 && times / looked.length > SAME && !isAnthology(found)))) {
            return { owner, found };
        }

        return { owner, found: isNobody(names) ? undefined : await this.sources.record({ title, artists: names }) };
    }

    /** The ones that are listened to the most, before */
    private unknown() {
        return this.database.query<IArtistRow>(
            `select artists.id, ${namesOf('artists.id')} as names,
                array(select title from (
                    select tracks.title, file_id, row_number() over (partition by album_id order by file_id) as place
                    from ${SEEN_TRACKS} where tracks.artists = array[artists.id] and ${TRACK_SEEN}
                ) as own order by place, file_id limit ${SONGS}) as songs
             from artists join (
                select artist as id, coalesce(sum(times), 0) as times
                from ${SEEN_TRACKS} cross join unnest(tracks.artists) as artist
                left join (select file_id, sum(times) as times from plays group by file_id) as played using (file_id)
                where ${TRACK_SEEN} group by artist
             ) as playing using (id) left join artist_links on artist_id = artists.id
             where asked_at is null or asked_at < now() - interval '${OLD} days'
             order by asked_at nulls first, times desc, artists.id limit ${SOME}`,
        );
    }

    /**
     * By the songs that it signs alone, of as many records as there are: there are many with the same name, but not with
     * the same songs. If they are of several, somebody has put two artists together
     */
    private async recognise(artists: IArtistRow[]): Promise<IKnown[]> {
        const songs = artists.flatMap(({ id, names, songs: titles }) =>
            isNobody(names) ? [] : titles.map((title) => ({ id, title, artists: names })),
        );
        const owners = await this.sources.ownersOf(songs.map(({ title, artists: names }) => ({ title, artists: names })));

        return artists.map(({ id }) => {
            const said = owners.flatMap((owner, index) => (owner && songs[index].id === id ? owner.artist : []));
            const [mbid] = mostSaid(said);
            const [, others] = mostSaid(said.filter((one) => one !== mbid));

            return { id, mbid: mbid ?? null, mixed: others >= MIXED };
        });
    }

    private async keep(artists: IKnown[]) {
        // Knowing who it is already says something: if the others do not answer, they are asked again tomorrow
        const genres = await this.unless(() => this.sources.genresOf(artists.flatMap(({ mbid }) => mbid ?? [])));

        for (const { id, mbid, mixed } of artists) {
            const likes = mbid ? await this.unless(() => this.sources.like(mbid)) : [];

            await this.database.query(
                `insert into artist_links (artist_id, mbid, genres, asked_at, mixed)
                 values ($1, $2, coalesce($3::text[], '{}'), now() - make_interval(days => $4), $5)
                 on conflict (artist_id) do update set mbid = excluded.mbid, asked_at = excluded.asked_at,
                    mixed = excluded.mixed,
                    genres = coalesce($3::text[], artist_links.genres)`,
                [id, mbid, genres && ((mbid && genres.get(mbid)) || []).flat(), genres && likes ? 0 : OLD - 1, mixed],
            );

            if (!likes) {
                continue;
            }

            await this.database.query(
                `with before as (delete from artist_likes where artist_id = $1 and mbid <> all($2::uuid[]))
                 insert into artist_likes (artist_id, mbid, key, score)
                 select $1, * from unnest($2::uuid[], $3::text[], $4::float[])
                 on conflict (artist_id, mbid) do update set key = excluded.key, score = excluded.score`,
                [id, likes.map((one) => one.id), likes.map(({ name }) => keyOf(name)), likes.map(({ score }) => score)],
            );
        }
    }

    /** Nothing when it does not answer */
    private async unless<T>(ask: () => Promise<T>): Promise<T | undefined> {
        try {
            return await ask();
        } catch (error) {
            this.logger.warn('What is asked outside does not answer', { error });

            return undefined;
        }
    }

    /** `hip hop` is the `Hip-Hop` of the catalogue. The ones that are not there begin with a capital, as the others */
    private async asHere(genres: string[][]) {
        const written = await this.database.query<{ genre: string }>(
            'select genre from tracks, unnest(genres) as genre group by genre order by count(*), genre',
        );
        const known = new Map(written.map(({ genre }) => [looseKeyOf(genre), genre]));
        const here = genres.map((names) => {
            const same = names.find((name) => known.has(looseKeyOf(name)));

            return same ? known.get(looseKeyOf(same))! : names[0].charAt(0).toUpperCase() + names[0].slice(1);
        });

        return [...new Map(here.map((genre) => [looseKeyOf(genre), genre])).values()].slice(0, GENRES);
    }
}

/** With how many times */
function mostSaid(all: string[]): [string | undefined, number] {
    const times = new Map<string, number>();

    all.forEach((one) => times.set(one, (times.get(one) ?? 0) + 1));

    return [...times].sort(([, one], [, other]) => other - one)[0] ?? [undefined, 0];
}

const isAnthology = ({ type }: IFound) => type === 'compilation';

/** All the ways to call it, the one of now first */
const namesOf = (artist: string) => `array(
    select name from (
        select name, 0 as place from artists as own where own.id = ${artist}
        union all select name, 1 from artist_names where artist_names.artist_id = ${artist}
    ) as called order by place, name)`;

const isNobody = (names: string[]) => names.some((name) => NOBODY.includes(keyOf(name)));
