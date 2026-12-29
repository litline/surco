import { inject, injectable } from 'inversify';

import { AlbumType, Edition } from '../../../package';

import { likeness } from '../../../music/match-songs.function';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';
import { IMetricsService, MetricsTokens } from '../../crosscutting/metrics';

import { isSameName, isSameTitle, withoutEdition } from '../functions/same-name.function';
import { IFound, IOwner, ISourcesService, IWanted, IWantedEdition } from '../interfaces/outside.service.interface';

const MUSICBRAINZ = 'https://musicbrainz.org/ws/2';
const WIKIDATA = 'https://query.wikidata.org/sparql';
const LISTENBRAINZ = 'https://labs.api.listenbrainz.org';
const SERVICES: Record<string, string> = {
    [new URL(MUSICBRAINZ).host]: 'musicbrainz',
    [new URL(WIKIDATA).host]: 'wikidata',
    [new URL(LISTENBRAINZ).host]: 'listenbrainz',
};
/** The one that its own pages use */
const ALGORITHM = 'session_based_days_7500_session_300_contribution_5_threshold_10_limit_100_filter_True_skip_30';
/** They ask for one each second, at most. There is no hurry, and others may ask from the same address */
const PAUSE = 2000;
const TIMEOUT = 15_000;
/** When it has too much to do, MusicBrainz says no to some by chance, and to come back in a second */
const TRIES = 8;
/** If it asks to wait more than this, it is left for another time */
const PATIENCE = 30_000;
const BUSY = [429, 503];
/** From 0 to 100, how sure MusicBrainz is of what it found */
const SURE = 85;
const FOUND = 5;
/** Of a record, there can be tens of them */
const EDITIONS = 50;
/** The ones that are looked at with their songs: each one is a question */
const LOOKED = 3;
/** From 0 to 1. With this, no other one can be better, and under the other it is another record */
const EQUAL = 0.95;
const LIKE = 0.3;

const UUID = /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i;
const DAY = /^\d{4}(-\d{2}(-\d{2})?)?$/;
const TYPES: Record<string, AlbumType> = { Album: 'album', EP: 'ep', Single: 'single' };

/** What is used of what they answer. musicbrainz.org/doc/MusicBrainz_API */
interface IRecord {
    id: string;
    title: string;
    score?: number;
    'artist-credit'?: { name: string; artist: { id: string; name: string } }[];
    'first-release-date'?: string;
    'primary-type'?: string;
    'secondary-types'?: string[];
    genres?: { name: string; count: number }[];
}

interface IRelease {
    id: string;
    title: string;
    score?: number;
    status?: string;
    date?: string;
    'track-count'?: number;
    'artist-credit'?: IRecord['artist-credit'];
    'release-group'?: IRecord;
    media?: { position: number; tracks?: { position: number; title: string; length?: number | null }[] }[];
}

/** labs.api.listenbrainz.org/acr-lookup */
interface IOwned {
    index: number;
    artist_credit_name: string;
    artist_mbids: string[];
    recording_name: string;
    release_mbid: string;
}

interface IRow {
    artist: { value: string };
    what: { value: string };
    genre: { value: string; 'xml:lang': string };
}

@injectable()
export class SourcesService implements ISourcesService {
    public readonly ready: boolean;
    /** The last thing that was asked to each one, for the next one to wait */
    private readonly last = new Map<string, Promise<unknown>>();
    private readonly headers: Record<string, string>;

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        { metadataContact, appVersion }: Pick<IEnvironmentService, 'appVersion' | 'metadataContact'>,
        @inject(MetricsTokens.IMetricsService) private readonly metrics: Pick<IMetricsService, 'count' | 'measure'>,
    ) {
        this.ready = !!metadataContact;
        this.headers = { 'user-agent': `Surco/${appVersion ?? 'development'} ( ${metadataContact} )` };
    }

    public async ownersOf(songs: IWanted[]) {
        const owners = songs.map((): IOwner | undefined => undefined);

        if (!songs.length) {
            return owners;
        }

        const found = await this.ask<IOwned[]>(
            `${LISTENBRAINZ}/acr-lookup/json`,
            songs.map(({ title, artists }) => ({ artist_credit_name: artists[0], recording_name: withoutEdition(title) })),
        );

        for (const { index, artist_credit_name, artist_mbids, recording_name, release_mbid } of found) {
            const wanted = songs[index];
            const [artist, ...others] = artist_mbids ?? [];

            // Of two that play together, it does not say which one is which
            if (
                wanted?.artists.some((name) => isSameName(name, artist_credit_name)) &&
                isSameTitle(wanted.title, recording_name) &&
                !others.length &&
                UUID.test(artist)
            ) {
                owners[index] = { artist, release: release_mbid };
            }
        }

        return owners;
    }

    public async recordOf(release: string) {
        if (!UUID.test(release)) {
            return undefined;
        }

        const { 'release-group': record } = await this.ask<{ 'release-group'?: IRecord }>(
            `${MUSICBRAINZ}/release/${release}?inc=release-groups+genres&fmt=json`,
        );

        return record && toFound(record);
    }

    /** There are many artists with the same name: the one that has this title is the one of here */
    public async record({ title, artists }: IWanted): Promise<IFound | undefined> {
        const wanted = `releasegroup:${said(withoutEdition(title))} AND artist:(${artists.map(said).join(' OR ')})`;
        const { 'release-groups': records = [] } = await this.ask<{ 'release-groups'?: IRecord[] }>(
            `${MUSICBRAINZ}/release-group?query=${encodeURIComponent(wanted)}&fmt=json&limit=${FOUND}`,
        );

        for (const one of records) {
            const credit = one['artist-credit']?.find(({ name, artist }) =>
                artists.some((mine) => isSameName(mine, name) || isSameName(mine, artist.name)),
            );

            if ((one.score ?? 0) >= SURE && credit && isSameTitle(one.title, title)) {
                // Here it does not say its genres
                const whole = await this.ask<IRecord>(`${MUSICBRAINZ}/release-group/${one.id}?inc=genres&fmt=json`);

                return { ...toFound(whole), artist: { id: credit.artist.id, name: credit.artist.name } };
            }
        }

        return undefined;
    }

    /** By how many songs they have first, and then by how long each one is */
    public async edition({ title, artists, songs }: IWantedEdition): Promise<Edition | undefined> {
        const wanted = `release:${said(withoutEdition(title))} AND artist:(${artists.map(said).join(' OR ')})`;
        const { releases = [] } = await this.ask<{ releases?: IRelease[] }>(
            `${MUSICBRAINZ}/release?query=${encodeURIComponent(wanted)}&fmt=json&limit=${EDITIONS}`,
        );
        const far = (one: IRelease) =>
            Math.abs((one['track-count'] ?? 0) - songs.length) + (one.status === 'Official' ? 0 : 0.5);
        const near = releases
            .filter(
                (one) =>
                    isSameTitle(one.title, title) &&
                    one['artist-credit']?.some(({ name, artist }) =>
                        artists.some((mine) => isSameName(mine, name) || isSameName(mine, artist.name)),
                    ),
            )
            .sort((one, other) => far(one) - far(other))
            .slice(0, LOOKED);
        let best: { edition: Edition; like: number } | undefined;

        for (const { id } of near) {
            const edition = toEdition(
                await this.ask<IRelease>(
                    `${MUSICBRAINZ}/release/${id}?inc=recordings+artist-credits+release-groups&fmt=json`,
                ),
            );
            const like = likeness(songs, edition.songs);

            if (like >= LIKE && like > (best?.like ?? 0)) {
                best = { edition, like };
            }

            if (like >= EQUAL) {
                break;
            }
        }

        return best?.edition;
    }

    public async genresOf(artists: string[]) {
        const genres = new Map<string, string[][]>();
        const known = artists.filter((id) => UUID.test(id));

        if (!known.length) {
            return genres;
        }

        // P434: who it is in MusicBrainz. P136: genre
        const query = `select ?artist ?what ?genre where {
            values ?artist { ${known.map((id) => `"${id}"`).join(' ')} }
            ?one wdt:P434 ?artist; wdt:P136 ?what.
            ?what rdfs:label ?genre. filter(lang(?genre) in ("en", "es"))
        }`;
        const { results } = await this.ask<{ results: { bindings: IRow[] } }>(
            `${WIKIDATA}?format=json&query=${encodeURIComponent(query)}`,
        );
        const names = new Map<string, string[]>();

        // The English one first: it is how MusicBrainz says them
        results.bindings
            .sort((one, other) => one.genre['xml:lang'].localeCompare(other.genre['xml:lang']))
            .forEach(({ artist: { value: artist }, what, genre: { value: genre } }) => {
                const same = names.get(artist + what.value);

                if (same) {
                    same.push(genre);
                } else {
                    const first = [genre];

                    names.set(artist + what.value, first);
                    genres.set(artist, [...(genres.get(artist) ?? []), first]);
                }
            });

        return genres;
    }

    public async like(artist: string) {
        const others = await this.ask<{ artist_mbid: string; name: string; score: number }[]>(
            `${LISTENBRAINZ}/similar-artists/json?artist_mbids=${artist}&algorithm=${ALGORITHM}`,
        );

        return others.flatMap(({ artist_mbid: id, name, score }) =>
            UUID.test(id) && name && score > 0 && id !== artist ? [{ id, name, score }] : [],
        );
    }

    /** One after the other in each place, although the one before has failed */
    private ask<T>(url: string, body?: unknown): Promise<T> {
        const { host } = new URL(url);
        const before = this.last.get(host) ?? Promise.resolve();
        const answer = before.then(() => this.get<T>(url, body));

        this.last.set(
            host,
            answer.catch(() => {}).then(() => wait(PAUSE)),
        );

        return answer;
    }

    private async get<T>(url: string, body: unknown, tries = 1): Promise<T> {
        const { host } = new URL(url);
        const service = SERVICES[host];
        const say = (result: 'busy' | 'failed' | 'ok') => this.metrics.count('outside', { service, result });
        const ask = () =>
            fetch(url, {
                headers: {
                    ...{ ...this.headers, accept: 'application/json' },
                    ...(body ? { 'content-type': 'application/json' } : {}),
                },
                signal: AbortSignal.timeout(TIMEOUT),
                ...(body ? { method: 'POST', body: JSON.stringify(body) } : {}),
            });
        const response = await this.metrics.measure('outside', { service }, ask).catch((error) => {
            say('failed');

            throw error;
        });

        say(response.ok ? 'ok' : BUSY.includes(response.status) ? 'busy' : 'failed');

        const asked = 1000 * (Number(response.headers.get('retry-after')) || 0);

        if (BUSY.includes(response.status) && tries < TRIES && asked <= PATIENCE) {
            // The more it says no, the longer
            await wait(Math.max(asked, PAUSE + 1000 * (tries - 1)));

            return this.get(url, body, tries + 1);
        }

        if (!response.ok) {
            throw new Error(`${host}: ${response.status}`);
        }

        return (await response.json()) as T;
    }
}

const said = (text: string) => `"${text.replace(/["\\]/g, ' ')}"`;

const wait = (time: number) => new Promise((resolve) => setTimeout(resolve, time).unref());

function toFound({ id, title, genres = [], ...record }: IRecord): IFound {
    const released = record['first-release-date'];
    const type = record['secondary-types']?.includes('Compilation')
        ? 'compilation'
        : TYPES[record['primary-type'] ?? ''];

    return {
        id,
        title,
        ...(type && { type }),
        ...(released && DAY.test(released) && { released }),
        genres: [...genres].sort((one, other) => other.count - one.count).map(({ name }) => name),
    };
}

/** When a record is known by many editions, the date is the one of the first */
function toEdition(release: IRelease): Edition {
    const { id, title, date, status, media = [], 'release-group': record, 'artist-credit': credits = [] } = release;
    const released = [record?.['first-release-date'], date].find((day) => day && DAY.test(day));

    return {
        title,
        artist: credits[0]?.name ?? '',
        ...(released && { released }),
        ...(status && { official: status === 'Official' }),
        songs: media.flatMap(({ position: disc, tracks = [] }) =>
            tracks.map((track) => ({
                ...{ title: track.title, disc, track: track.position },
                ...(track.length && { duration: Math.round(track.length / 1000) }),
            })),
        ),
        url: `https://musicbrainz.org/release/${id}`,
    };
}
