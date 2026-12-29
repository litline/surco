import { Mock } from 'vitest';

import { getSurco } from '@mocks/catalog.mock';
import { ADA, addPeople, getDatabase } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';
import { getMetrics } from '@mocks/metrics.mock';

import { isSameTitle, withoutEdition } from './functions/same-name.function';
import { IFound, ISourcesService, IWanted } from './interfaces/outside.service.interface';
import { OutsideService } from './services/outside.service';
import { SourcesService } from './services/sources.service';

const ID = 'dddddddd-0000-4000-8000-00000000000';

describe('Titles', () => {
    it('should be the same in another edition', () => {
        expect(withoutEdition('El patio (Remastered 2003)')).toBe('El patio');
        expect(withoutEdition('Hijos del agobio - Edición especial')).toBe('Hijos del agobio');
        expect(withoutEdition('Vivir - Soñar')).toBe('Vivir - Soñar');
        expect(withoutEdition('(1999)')).toBe('(1999)');
        expect(isSameTitle('El Patio', 'El patio [Deluxe]')).toBe(true);
        expect(isSameTitle('El patio', 'Patio')).toBe(false);
        expect(isSameTitle('!!!', '???')).toBe(false);
    });
});

describe('Who knows about music', () => {
    const answer = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
    const credit = (name: string, id = `${ID}1`) => [{ name, artist: { id, name } }];
    const getSources = (...answers: Response[]) => {
        const fetching = vi.fn();
        const metrics = getMetrics();
        answers.forEach((one) => fetching.mockResolvedValueOnce(one));
        vi.stubGlobal('fetch', fetching);

        return { fetching, sources: new SourcesService({ metadataContact: 'music@example.com', appVersion: '1.2.3' }, metrics), metrics };
    };

    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('should not be asked without an address to give', () => {
        expect(new SourcesService({}, getMetrics()).ready).toBe(false);
        expect(getSources().sources.ready).toBe(true);
    });

    it('should say whose a song is, only when it is surely the same', async () => {
        const said = (index: number, more = {}) => ({
            ...{ index, artist_credit_name: 'Triana', recording_name: 'Abre la puerta' },
            ...{ artist_mbids: [`${ID}1`], release_mbid: `${ID}8`, ...more },
        });
        const { sources, fetching, metrics } = getSources(
            answer([
                said(5, { recording_name: 'Otra' }),
                said(4, { artist_mbids: [`${ID}1`, `${ID}2`] }),
                said(2, { artist_credit_name: 'Triana Pura' }),
                said(0),
                said(3, { artist_credit_name: 'TRIANA' }),
                said(9),
            ]),
        );
        const song = { title: 'Abre la puerta (Remastered)', artists: ['Triana', 'Los Triana'] };
        const owner = { artist: `${ID}1`, release: `${ID}8` };

        await expect(sources.ownersOf(Array.from({ length: 6 }, () => song))).resolves.toStrictEqual([
            ...[owner, undefined, undefined, owner, undefined, undefined],
        ]);
        const [, { headers, method, body }] = fetching.mock.calls[0];
        expect(method).toBe('POST');
        expect(headers['user-agent']).toBe('Surco/1.2.3 ( music@example.com )');
        expect(JSON.parse(body)[0]).toStrictEqual({ artist_credit_name: 'Triana', recording_name: 'Abre la puerta' });
        await expect(metrics.read('surco_outside_requests_total{service="listenbrainz",result="ok"}')).resolves.toBe(1);
        await expect(sources.ownersOf([])).resolves.toStrictEqual([]);
        expect(fetching).toHaveBeenCalledTimes(1);
    });

    it('should say what a record is by one of its editions', async () => {
        const record = { id: `${ID}9`, title: 'El patio', 'primary-type': 'Album', 'secondary-types': ['Compilation'] };
        const genres = [{ name: 'rock', count: 1 }, { name: 'flamenco', count: 7 }];
        const { sources, fetching } = getSources(
            answer({ 'release-group': { ...record, 'first-release-date': '1975-04-14', genres } }),
        );

        await expect(sources.recordOf(`${ID}8`)).resolves.toStrictEqual({
            ...{ id: `${ID}9`, title: 'El patio', type: 'compilation', released: '1975-04-14', genres: ['flamenco', 'rock'] },
        });
        await expect(sources.recordOf('no')).resolves.toBeUndefined();
        expect(fetching).toHaveBeenCalledTimes(1);
    });

    it('should find a record by its name only when its title and its artist are the same', async () => {
        vi.useFakeTimers();
        const record = { id: `${ID}9`, score: 100, title: 'El patio' };
        const { sources, fetching } = getSources(
            answer({
                'release-groups': [
                    { ...record, 'artist-credit': credit('Otra Triana') },
                    { ...record, 'artist-credit': credit('Triana'), score: 40 },
                    { ...record, 'artist-credit': credit('Triana'), title: 'El patio de mi casa' },
                    { ...record, 'artist-credit': credit('TRIANA') },
                ],
            }),
            answer({ 'release-groups': [] }),
            answer({ ...record, 'primary-type': 'EP', 'first-release-date': '', genres: [] }),
        );

        const first = expect(
            sources.record({ title: 'El patio (Remastered)', artists: ['Triana', 'Los "Triana"'] }),
        ).resolves.toStrictEqual({
            ...{ id: `${ID}9`, title: 'El patio', artist: { id: `${ID}1`, name: 'TRIANA' }, type: 'ep', genres: [] },
        });
        const second = expect(sources.record({ title: 'Otro', artists: ['Triana'] })).resolves.toBeUndefined();
        await vi.advanceTimersByTimeAsync(5000);
        await first;
        await second;
        const [url] = fetching.mock.calls[0];
        expect(new URL(url).searchParams.get('query')).toBe('releasegroup:"El patio" AND artist:("Triana" OR "Los  Triana ")');
    });

    it('should leave two seconds between two questions to the same one, also when the first one fails', async () => {
        vi.useFakeTimers();
        const { sources, fetching } = getSources(answer({}, 400), answer([]), answer({}));

        const first = expect(sources.recordOf(`${ID}1`)).rejects.toThrow('musicbrainz.org: 400');
        const second = expect(sources.recordOf(`${ID}2`)).resolves.toBeUndefined();
        const other = expect(sources.like(`${ID}1`)).resolves.toStrictEqual([]);
        await vi.advanceTimersByTimeAsync(1900);
        await first;
        await other;
        expect(fetching).toHaveBeenCalledTimes(2);
        await vi.advanceTimersByTimeAsync(200);
        await second;
        expect(fetching).toHaveBeenCalledTimes(3);
    });

    it('should insist when there is too much to do there', async () => {
        vi.useFakeTimers();
        const busy = Array.from({ length: 11 }, () => answer({}, 503));
        const { sources, fetching, metrics } = getSources(...busy.slice(0, 3), answer({}), ...busy.slice(3));

        const first = expect(sources.recordOf(`${ID}1`)).resolves.toBeUndefined();
        // Each time, a second more
        await vi.advanceTimersByTimeAsync(2000 + 3000 + 3900);
        expect(fetching).toHaveBeenCalledTimes(3);
        await vi.advanceTimersByTimeAsync(100);
        await first;
        expect(fetching).toHaveBeenCalledTimes(4);

        const second = expect(sources.recordOf(`${ID}1`)).rejects.toThrow('musicbrainz.org: 503');
        await vi.advanceTimersByTimeAsync(40_000);
        await second;
        expect(fetching).toHaveBeenCalledTimes(12);
        await expect(metrics.read('surco_outside_requests_total{service="musicbrainz",result="busy"}')).resolves.toBe(11);
    });

    it('should wait as much as it is asked to, and leave it when it is too much', async () => {
        vi.useFakeTimers();
        const later = (seconds: number) => new Response('{}', { status: 429, headers: { 'retry-after': `${seconds}` } });
        const { sources, fetching } = getSources(later(20), answer([]), later(60));

        const first = expect(sources.like(`${ID}1`)).resolves.toStrictEqual([]);
        await vi.advanceTimersByTimeAsync(19_900);
        expect(fetching).toHaveBeenCalledTimes(1);
        await vi.advanceTimersByTimeAsync(100);
        await first;

        const second = expect(sources.like(`${ID}1`)).rejects.toThrow('labs.api.listenbrainz.org: 429');
        await vi.advanceTimersByTimeAsync(2000);
        await second;
        expect(fetching).toHaveBeenCalledTimes(3);
    });

    it('should choose the edition by its songs', async () => {
        vi.useFakeTimers();
        const release = (id: number, changes = {}) => ({
            ...{ id: `${ID}${id}`, title: 'El patio', status: 'Official', 'track-count': 2, 'artist-credit': credit('Triana') },
            ...changes,
        });
        const media = (...lengths: (number | null)[]) => [
            { position: 1, tracks: lengths.map((length, index) => ({ position: index + 1, title: `Song ${index}`, length })) },
        ];
        const { sources, fetching } = getSources(
            answer({
                releases: [
                    release(1, { 'track-count': 9 }),
                    release(2, { title: 'Otro' }),
                    release(3, { 'artist-credit': credit('Smash') }),
                    release(4, { status: 'Bootleg' }),
                    release(5),
                ],
            }),
            answer(release(5, { media: media(100_000, 500_000), date: '1990', 'release-group': { 'first-release-date': '1975-04' } })),
            answer(release(4, { status: 'Bootleg', media: media(200_400, null), date: '1980' })),
            answer(release(1, { media: media(1000, 1000, 1000) })),
            answer({}),
        );
        const songs = [
            { title: 'Uno', disc: 1, track: 1, duration: 201 },
            { title: 'Song 1', disc: 1, track: 2, duration: 300 },
        ];
        const found = expect(sources.edition({ title: 'El patio', artists: ['Triana'], songs })).resolves.toStrictEqual({
            ...{ title: 'El patio', artist: 'Triana', released: '1980', official: false, url: `https://musicbrainz.org/release/${ID}4` },
            songs: [
                { title: 'Song 0', disc: 1, track: 1, duration: 200 },
                { title: 'Song 1', disc: 1, track: 2 },
            ],
        });
        await vi.advanceTimersByTimeAsync(10_000);
        await found;
        // Never the ones of others, and only some
        expect(fetching.mock.calls.slice(1).map(([url]) => url.split('/release/')[1][35])).toStrictEqual(['5', '4', '1']);

        const none = expect(sources.edition({ title: 'El patio', artists: ['Triana'], songs })).resolves.toBeUndefined();
        await vi.advanceTimersByTimeAsync(5000);
        await none;
    });

    it('should say genres and who is like who', async () => {
        const row = (what: string, genre: string, lang: string) => ({
            ...{ artist: { value: `${ID}1` }, what: { value: what }, genre: { value: genre, 'xml:lang': lang } },
        });
        const { sources, fetching } = getSources(
            answer({
                results: {
                    bindings: [
                        ...[row('Q1', 'rock andaluz', 'es'), row('Q1', 'Andalusian rock', 'en')],
                        row('Q2', 'copla', 'es'),
                    ],
                },
            }),
            answer([
                { artist_mbid: `${ID}2`, name: 'Smash', score: 30 },
                { artist_mbid: `${ID}1`, name: 'Triana', score: 90 },
                { artist_mbid: 'nobody', name: 'Nadie', score: 20 },
            ]),
        );

        await expect(sources.genresOf(['"} drop', `${ID}1`])).resolves.toStrictEqual(
            new Map([[`${ID}1`, [['Andalusian rock', 'rock andaluz'], ['copla']]]]),
        );
        expect(decodeURIComponent(fetching.mock.calls[0][0])).not.toContain('drop');
        await expect(sources.genresOf([])).resolves.toStrictEqual(new Map());
        await expect(sources.like(`${ID}1`)).resolves.toStrictEqual([{ id: `${ID}2`, name: 'Smash', score: 30 }]);
    });
});

describe('What is said outside', () => {
    let database: Awaited<ReturnType<typeof getDatabase>>;
    let surco: Awaited<ReturnType<typeof getSurco>>;

    const owner = (release = `${ID}8`) => ({ artist: `${ID}1`, release });
    const PATIO: IFound = { id: `${ID}9`, title: 'El patio', type: 'album', released: '1975', genres: ['hip hop', 'rock'] };
    const getOutside = (more: { ready?: boolean } & Partial<Record<keyof Omit<ISourcesService, 'ready'>, Mock>> = {}) => {
        const sources = {
            ready: true,
            // Everything of Triana is known
            ownersOf: vi.fn(async (songs: IWanted[]) =>
                songs.map(({ artists }) => (artists[0] === 'Triana' ? owner() : undefined)),
            ),
            recordOf: vi.fn().mockResolvedValue(PATIO),
            record: vi.fn().mockResolvedValue(undefined),
            edition: vi.fn().mockResolvedValue(undefined),
            genresOf: vi.fn().mockResolvedValue(new Map()),
            like: vi.fn().mockResolvedValue([]),
            ...more,
        };
        const logger = getLoggerService();
        const metrics = getMetrics();

        return { sources, logger, metrics, outside: new OutsideService(database, sources, logger, metrics) };
    };
    const links = () =>
        database.query(
            `select name, mbid, genres, current_date - asked_at::date as days,
                (select count(*)::int from artist_likes where artist_likes.artist_id = artists.id) as likes
             from artist_links join artists on artists.id = artist_id order by name`,
        );
    const publish = async (title: string, artist: string) => {
        const { id } = await surco.record(['Uno', 'Dos'], { title, artist });
        await surco.albums.setState(ADA, id, 'published');

        return id;
    };

    beforeAll(async () => {
        database = await getDatabase();
        await addPeople(database);
    });
    afterAll(() => database.close());
    beforeEach(async () => {
        surco = await getSurco(database);
    });
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.useRealTimers();
    });

    it('should learn who each artist is, only once', async () => {
        await publish('El patio', 'Triana');
        await publish('Nada', 'Desconocida');
        await publish('Sevilla', 'Varios artistas');
        // Nobody listens to it yet
        await surco.record(['Uno'], { title: 'Borrador', artist: 'Dora' });
        const { outside, sources } = getOutside({
            genresOf: vi.fn().mockResolvedValue(new Map([[`${ID}1`, [['flamenco rock', 'rock andaluz'], ['rock']]]])),
            like: vi.fn().mockResolvedValue([{ id: `${ID}2`, name: 'Smásh', score: 30 }]),
        });

        await outside.learn();
        await expect(links()).resolves.toStrictEqual([
            { name: 'Desconocida', mbid: null, genres: [], days: 0, likes: 0 },
            { name: 'Triana', mbid: `${ID}1`, genres: ['flamenco rock', 'rock andaluz', 'rock'], days: 0, likes: 1 },
            { name: 'Varios artistas', mbid: null, genres: [], days: 0, likes: 0 },
        ]);
        await expect(database.query('select key, score from artist_likes')).resolves.toStrictEqual([
            { key: 'smash', score: 30 },
        ]);
        // All of them at once
        expect(sources.ownersOf).toHaveBeenCalledTimes(1);
        expect(sources.ownersOf.mock.calls[0][0]).toHaveLength(4);

        await outside.learn();
        expect(sources.ownersOf).toHaveBeenCalledTimes(1);
        await database.query(`update artist_links set asked_at = now() - interval '91 days'`);
        sources.like.mockResolvedValue([{ id: `${ID}3`, name: 'Alameda', score: 10 }]);
        await outside.learn();
        await expect(database.query('select key from artist_likes')).resolves.toStrictEqual([{ key: 'alameda' }]);
    });

    it('should keep what one of them says although the others do not answer, and rest when nobody does', async () => {
        await publish('El patio', 'Triana');
        const { outside, sources, logger } = getOutside({ genresOf: vi.fn().mockRejectedValue(new Error('No')) });

        vi.useFakeTimers({ toFake: ['Date'] });
        sources.ownersOf.mockRejectedValueOnce(new Error('No'));
        await outside.learn();
        await outside.learn();
        expect(sources.ownersOf).toHaveBeenCalledTimes(1);
        expect(logger.warn).toHaveBeenCalledTimes(1);

        vi.setSystemTime(Date.now() + 11 * 60_000);
        await outside.learn();
        // Tomorrow it is 90 days old
        await expect(links()).resolves.toMatchObject([{ mbid: `${ID}1`, genres: [], days: 89 }]);
    });

    it('should not ask anything without an address to give', async () => {
        const id = await publish('El patio', 'Triana');
        const { outside, sources } = getOutside({ ready: false });

        await outside.learn();
        await expect(outside.suggest(id)).resolves.toBeUndefined();
        expect(sources.ownersOf).not.toHaveBeenCalled();
    });

    it('should see when the songs of one artist are of two, by looking at all of its records', async () => {
        const id = await publish('El patio', 'Triana');
        await publish('Otro', 'Triana');
        const { outside } = getOutside({
            // The second one of each record is of somebody else
            ownersOf: vi.fn(async (songs: IWanted[]) =>
                songs.map(({ title }) => ({ ...owner(), artist: title === 'Dos' ? `${ID}2` : `${ID}1` })),
            ),
        });

        await outside.learn();
        const { id: triana } = (await surco.catalog.album(id)).artist;
        await expect(surco.names.one(triana)).resolves.toMatchObject({ mixed: true });
        expect((await surco.catalog.vocabulary()).people).toMatchObject([{ id: triana, mixed: true }]);

        // Who says that they were two asks again
        await surco.names.split(ADA, triana, { to: { name: 'Triana', detail: 'Cádiz' }, albums: [id] });
        await expect(surco.names.one(triana)).resolves.not.toHaveProperty('mixed');
    });

    it('should say which records are of another one with the same name, before they are here', async () => {
        const id = await publish('El patio', 'Triana');
        const { outside, sources } = getOutside();
        const { id: triana } = (await surco.catalog.album(id)).artist;
        const records = [
            { artistId: triana, songs: ['Suya', 'Otra'] },
            { artistId: triana, songs: ['Ajena'] },
            { artistId: ADA, songs: ['Uno'] },
            { artistId: triana, songs: ['Nadie la conoce'] },
        ];

        // Nobody knows who it is yet
        await expect(outside.homonyms(records)).resolves.toStrictEqual([]);
        await outside.learn();
        sources.ownersOf.mockImplementation(async (songs: IWanted[]) =>
            songs.map(({ title }) =>
                title.startsWith('Nadie') ? undefined : { ...owner(), artist: title === 'Suya' ? `${ID}1` : `${ID}2` },
            ),
        );
        await expect(outside.homonyms(records)).resolves.toStrictEqual([{ record: 1 }]);

        const { id: other } = await surco.record(['Uno'], { title: 'Cai', artist: { name: 'Triana', detail: 'Cádiz' } });
        const { id: cadiz } = (await surco.catalog.album(other)).artist;
        await database.query('insert into artist_links (artist_id, mbid) values ($1, $2)', [cadiz, `${ID}2`]);
        await expect(outside.homonyms(records)).resolves.toStrictEqual([{ record: 1, artistId: cadiz }]);

        sources.ownersOf.mockRejectedValue(new Error('No'));
        await expect(outside.homonyms(records)).resolves.toStrictEqual([]);
        await expect(getOutside({ ready: false }).outside.homonyms(records)).resolves.toStrictEqual([]);
    });

    it('should compare a record that is not here yet, by all the names of its artist', async () => {
        await publish('El patio', 'Triana');
        await database.query(
            `insert into artist_names (artist_id, name, key) select id, 'Los Triana', 'los triana' from artists where name = 'Triana'`,
        );
        const edition = { title: 'Hijos del agobio', artist: 'Triana', songs: [], url: 'http://music' };
        const { outside, sources } = getOutside({ edition: vi.fn().mockResolvedValue(edition) });
        const wanted = { title: 'Hijos del agobio', artist: 'TRIANA', songs: [{ title: 'Uno', disc: 1 }] };

        await expect(outside.compare(wanted)).resolves.toBe(edition);
        expect(sources.edition).toHaveBeenCalledWith({ ...wanted, artist: undefined, artists: ['Triana', 'Los Triana'] });
        await outside.compare({ ...wanted, artist: 'Smash' });
        expect(sources.edition.mock.calls[1][0].artists).toStrictEqual(['Smash']);
        await expect(outside.compare({ ...wanted, artist: 'Varios artistas' })).resolves.toBeUndefined();
        expect(sources.edition).toHaveBeenCalledTimes(2);
        sources.edition.mockRejectedValue(new Error('No'));
        await expect(outside.compare(wanted)).rejects.toMatchObject({ status: 503 });
        await expect(getOutside({ ready: false }).outside.compare(wanted)).resolves.toBeUndefined();
    });

    it('should say what could be written on a record, as it is written here', async () => {
        const id = await publish('El patio', 'Triana');
        await database.query(`update tracks set genres = '{Hip-Hop,Rock Andaluz}'`);
        const { outside, sources, metrics } = getOutside({
            genresOf: vi.fn().mockResolvedValue(new Map([[`${ID}1`, [['Andalusian rock', 'rock andaluz'], ['Rock']]]])),
        });

        await expect(outside.suggest(id)).resolves.toStrictEqual({
            ...{ title: 'El patio', artist: 'Triana', type: 'album', released: '1975' },
            ...{ genres: ['Hip-Hop', 'Rock', 'Rock Andaluz'], url: `https://musicbrainz.org/release-group/${ID}9` },
        });
        expect(sources.record).not.toHaveBeenCalled();
        sources.ownersOf.mockRejectedValue(new Error('No'));
        await expect(outside.suggest(id)).rejects.toMatchObject({ status: 503 });
        await expect(outside.suggest(ADA)).rejects.toMatchObject({ status: 404 });
        await expect(metrics.read('surco_label_suggestions_total{result="found"}')).resolves.toBe(1);
        await expect(metrics.read('surco_label_suggestions_total{result="failed"}')).resolves.toBe(1);
    });

    it('should not take another record of the same songs for it', async () => {
        const id = await publish('El patio', 'Triana');
        const { outside, sources } = getOutside();
        const best = { ...PATIO, title: 'Lo mejor', type: 'compilation' };

        // Only two songs, and another title
        sources.recordOf.mockResolvedValue({ ...PATIO, title: 'Otro' });
        await expect(outside.suggest(id)).resolves.toBeUndefined();
        expect(sources.record).toHaveBeenCalledWith({ title: 'El patio', artists: ['Triana'] });

        const { id: long } = await surco.record(['Uno', 'Dos', 'Tres', 'Cuatro'], { title: 'Hijos' });
        await expect(outside.suggest(long)).resolves.toMatchObject({ title: 'Otro' });
        sources.recordOf.mockResolvedValue(best);
        sources.record.mockResolvedValue({ ...PATIO, title: 'Hijos', artist: { id: `${ID}1`, name: 'TRIANA' } });
        await expect(outside.suggest(long)).resolves.toMatchObject({ title: 'Hijos', artist: 'TRIANA' });

        // Of many people there is nothing to look for by its name
        const { id: many } = await surco.record(['Uno'], { title: 'Sevilla', artist: 'Varios artistas' });
        sources.record.mockClear();
        await expect(outside.suggest(many)).resolves.toBeUndefined();
        expect(sources.record).not.toHaveBeenCalled();
    });
});
