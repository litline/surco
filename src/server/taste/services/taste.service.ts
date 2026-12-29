import { inject, injectable } from 'inversify';

import { IS_SOMEBODY } from '../../catalog/functions/artist-names.function';
import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IMetricsService, MetricsTokens } from '../../crosscutting/metrics';
import { SEEN_TRACKS, TRACK_SEEN } from '../../music/consts/seen.const';

import { buildMap } from '../functions/build-map.function';
import { similarTo } from '../functions/similar-to.function';
import { suggest } from '../functions/suggest.function';
import { IHeard, IMap, ISongFacts, ITie, Tie } from '../interfaces/map.interface';
import { ISuggestions, ITasteService } from '../interfaces/taste.service.interface';

const MINUTE = 60_000;
/** What is published takes this long to be proposed. What is withdrawn, nothing: it is looked at when it is shown */
const FRESH = 30 * MINUTE;
/** Of who has just begun: each song says a lot */
const SOON = 10 * MINUTE;
/** With fewer artists, somebody has just begun */
const FEW = 5;
/** People whose suggestions are remembered */
const PEOPLE = 2000;
/** Of each person, the artists that say what goes with what */
const TOP = 50;
/** With few people, what two of them share can be by chance */
const DOUBT = 3;
const KINDS: Tie[] = ['person', 'group', 'people', 'outside'];
/** Days until a play counts half */
const HALF = 90;

/** Two artists are close when the same people listen to both. Not when it is only one: it would tell who */
const PEOPLE_TIES = `with listened as (
        select user_id, artist, row_number() over (partition by user_id order by sum(times) desc, artist) as place
        from plays join tracks using (file_id), unnest(artists) as artist
        where day > current_date - 365 group by user_id, artist
    ), top as (select user_id, artist from listened where place <= ${TOP}),
    sizes as (select artist, count(*) as people from top group by artist)
    select top.artist as one, other.artist as other, 'people' as kind,
        (count(*) / (sqrt(one.people * two.people) + ${DOUBT}))::float as amount
    from top join top as other on other.user_id = top.user_id and other.artist > top.artist
    join sizes as one on one.artist = top.artist join sizes as two on two.artist = other.artist
    group by top.artist, other.artist, one.people, two.people having count(*) >= 2`;

/**
 * What is said outside, only of the ones that are here. They are found by who they are. By their name, only the ones that
 * nobody knows outside, and that are the only ones with it: any other one is another artist
 */
const OUTSIDE_TIES = `with best as (select artist_id, max(score) as score from artist_likes group by artist_id)
    select artist_likes.artist_id as one, found.id as other, 'outside' as kind,
        max(sqrt(artist_likes.score / best.score))::float as amount
    from artist_likes join best using (artist_id) join lateral (
        select artist_id as id from artist_links where mbid = artist_likes.mbid
        union select id from (
            select id, count(*) over () as times from (
                select id from artists where key = artist_likes.key and ${IS_SOMEBODY}
                union select artist_id from artist_names where key = artist_likes.key
            ) as called
        ) as named where times = 1 and not exists (select from artist_links where artist_id = named.id and mbid is not null)
    ) as found on true group by 1, 2`;

@injectable()
export class TasteService implements ITasteService {
    private known?: { until: number; map: Promise<IMap> };
    private renewing = false;
    private readonly people = new Map<string, { until: number; day: string; suggestions: Promise<ISuggestions> }>();

    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(MetricsTokens.IMetricsService) private readonly metrics: Pick<IMetricsService, 'measure' | 'set'>,
    ) {}

    /** Only the first one waits: the others have the one of before while the next one is made */
    public map() {
        if (!this.known) {
            return this.renew();
        }

        if (this.known.until <= Date.now() && !this.renewing) {
            this.renewing = true;
            void this.renew()
                .catch(() => {})
                .finally(() => (this.renewing = false));
        }

        return this.known.map;
    }

    /** The same the whole day: nobody finds another list when it goes back to the one it was listening to */
    public of(userId: string) {
        const day = new Date().toDateString();
        const before = this.people.get(userId);

        if (before && before.day === day && before.until > Date.now()) {
            return before.suggestions;
        }

        const suggestions = this.ask(userId, day);
        const one = { until: Infinity, day, suggestions };

        this.people.delete(userId);
        this.people.set(userId, one);
        suggestions.then(
            ({ artists }) => artists.length < FEW && (one.until = Date.now() + SOON),
            () => this.people.get(userId) === one && this.people.delete(userId),
        );

        if (this.people.size > PEOPLE) {
            this.people.delete(this.people.keys().next().value!);
        }

        return suggestions;
    }

    public async similar(id: string) {
        const map = await this.map();
        const song = map.songs.get(id);

        if (!song) {
            throw notFound('Song');
        }

        const songs = await this.metrics.measure('taste', { work: 'similar' }, () => similarTo(map, song));

        return songs.map((one) => one.id);
    }

    private async ask(userId: string, day: string) {
        const [map, heard] = await Promise.all([
            this.map(),
            this.database.query<IHeard>(
                `select file_id as id, coalesce(times, 0)::float as times, favorites.user_id is not null as favorite,
                    listed.file_id is not null as listed
                 from (
                    select file_id, sum(times * power(0.5, (current_date - day) / ${HALF}.0)) as times
                    from plays where user_id = $1 group by file_id
                 ) as played
                 full join (select * from favorites where user_id = $1) as favorites using (file_id)
                 full join (
                    select distinct file_id from playlist_tracks join playlists on playlists.id = playlist_id
                    where user_id = $1
                 ) as listed using (file_id)
                 order by file_id`,
                [userId],
            ),
        ]);

        return this.metrics.measure('taste', { work: 'person' }, () => suggest(map, heard, `${day} ${userId}`));
    }

    private renew() {
        const map = this.metrics.measure('taste', { work: 'map' }, () => this.draw());
        const before = this.known;

        // The one of before is good until this one arrives
        if (!before) {
            this.known = { until: Date.now() + FRESH, map };
        }

        map.then(
            () => (this.known = { until: Date.now() + FRESH, map }),
            () => (this.known = before && { ...before, until: Date.now() + MINUTE }),
        );

        return map;
    }

    private async draw() {
        const [songs, same, people, outside, genres] = await Promise.all([
            this.database.query<ISongFacts>(
                `select file_id as id, album_id as album, artists, genres, moods, tags, year / 10 * 10 as decade,
                    cover_id as "coverId", coalesce(people, 0) as people
                 from ${SEEN_TRACKS} left join (
                    select file_id, count(distinct user_id)::int as people from plays
                    where day > current_date - ${HALF} group by file_id
                 ) as lately using (file_id)
                 where ${TRACK_SEEN} order by file_id`,
            ),
            this.database.query<ITie>(
                `select one.id as one, other.id as other, 'person' as kind, 1 as amount
                 from artists as one join artists as other on other.person_id = one.person_id and other.id > one.id
                 union all select group_id, member_id, 'group', 1 from memberships`,
            ),
            this.database.query<ITie>(PEOPLE_TIES),
            this.database.query<ITie>(OUTSIDE_TIES),
            this.database.query<{ id: string; genres: string[] }>(
                `select artist_id as id, genres from artist_links where genres <> '{}'`,
            ),
        ]);

        const ties = [...same, ...people, ...outside];

        KINDS.forEach((kind) => this.metrics.set('ties', { kind }, ties.filter((tie) => tie.kind === kind).length));

        return buildMap(songs, ties, new Map(genres.map((one) => [one.id, one.genres])));
    }
}
