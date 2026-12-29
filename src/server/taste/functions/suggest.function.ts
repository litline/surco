import { IHeard, IMap, IMapSong } from '../interfaces/map.interface';
import { ISuggestedList, ISuggestions, Suggested } from '../interfaces/taste.service.interface';
import { chances } from './chance.function';
import { ALIKE, groupArtists, sizeOf } from './group-artists.function';
import { ICandidate, pickSongs } from './pick-songs.function';
import { reachOf, scorer } from './scorer.function';
import { likingOf, tasteOf } from './taste-of.function';
import { addTo, likenessTo } from './vectors.function';

const SONGS = 30;
/** Of what is for discovering, the ones of artists that are already known, at most, unless there are no others */
const BY_KNOWN = 10;
/** With fewer songs it is not a list yet */
const ENOUGH = 10;
const ALBUMS = 20;
const MIXES: Suggested[] = ['mix1', 'mix2', 'mix3', 'mix4'];
/** Of who is already known, in what is for discovering */
const KNOWN = 0.6;
/** Songs of a record that somebody may have listened to without knowing it */
const TRIED = 0.2;
/** What a record is worth is what its best songs are: a long one does not lose for having others */
const BEST = 5;
const NEIGHBOURS = 12;
const REASONS = 3;
const WORDS = 6;

/** Everything that is proposed to somebody. With the same seed, always the same */
export function suggest(map: IMap, heard: IHeard[], seed: string): ISuggestions {
    const taste = tasteOf(map, heard);
    const groups = groupArtists(map, taste).slice(0, MIXES.length);
    const liked = new Map(heard.flatMap((one) => (map.songs.has(one.id) ? [[one.id, likingOf(one)]] : [])));
    const score = scorer(map, taste, seed, KNOWN);
    const songs = [...map.songs.values()];
    const fresh = songs.filter(({ id }) => !liked.has(id)).map((song) => ({ song, score: score(song) }));

    const discover = discoverIn(map, taste.artists, groups, fresh);
    const used = new Set(discover.map(({ id }) => id));
    const mixes = groups.flatMap((group, index): ISuggestedList[] => {
        const mixed = mix(map, group, liked, used, fresh, seed);

        mixed.forEach(({ id }) => used.add(id));

        return mixed.length < ENOUGH ? [] : [toList(MIXES[index], mixed, [...group.keys()])];
    });

    return {
        lists: [...(discover.length < ENOUGH ? [] : [toList('discover', discover, [])]), ...mixes],
        albums: albumsIn(map, liked, fresh),
        because: groups
            .slice(0, REASONS)
            .map((group) => reason(map, taste.artists, [...group.keys()][0]))
            .filter(({ artists }) => artists.length >= REASONS),
        artists: [...taste.artists].sort(([, one], [, other]) => other - one).map(([id]) => id),
        ...summary(map, liked),
        heard: liked.size,
        songs: songs.length,
    };
}

const toList = (id: Suggested, songs: IMapSong[], artists: string[]): ISuggestedList => {
    const coverId = songs.find((song) => song.coverId)?.coverId;

    return { id, artists, songs: songs.map((song) => song.id), ...(coverId && { coverId }) };
};

/** What was never listened to, with as much of each taste as there is in what is listened to */
function discoverIn(map: IMap, known: Map<string, number>, groups: Map<string, number>[], fresh: ICandidate[]) {
    const reaches = groups.map((artists) => reachOf(map, { artists, words: new Map() }));
    const total = groups.reduce((sum, group) => sum + sizeOf(group), 0);
    const candidates = fresh.map(({ song, score }): ICandidate => {
        let group: number | undefined;
        let most = 0;

        reaches.forEach((reach, index) =>
            song.artists.forEach((artist) => {
                const close = reach.get(artist) ?? 0;

                if (close > most) {
                    [group, most] = [index, close];
                }
            }),
        );

        return { song, score, group };
    });

    const isKnown = ({ song }: ICandidate) => song.artists.some((artist) => known.has(artist));
    const pick = (some: ICandidate[]) =>
        pickSongs(some, {
            count: SONGS,
            perArtist: 2,
            perAlbum: 2,
            ...(total && { shares: groups.map((group) => sizeOf(group) / total) }),
        });
    const unknown = pick(candidates.filter((one) => !isKnown(one)));
    const familiar = pick(candidates.filter(isKnown)).slice(0, Math.max(BY_KNOWN, SONGS - unknown.length));
    const others = unknown.slice(0, SONGS - familiar.length);

    // One of somebody known after each two of the others, and not all of them together
    return [
        ...others.flatMap((one, index) => (index % 2 ? [one, familiar[(index - 1) / 2]] : [one])),
        ...familiar.slice(Math.floor(others.length / 2)),
    ].flatMap((one) => one?.song ?? []);
}

/** Half of what is liked, and half of what is close to it: one of each */
function mix(
    map: IMap,
    artists: Map<string, number>,
    liked: Map<string, number>,
    used: Set<string>,
    fresh: ICandidate[],
    seed: string,
) {
    // Only what is written on what is liked of them, and not of everything
    const own = [...artists.keys()].flatMap((artist) => map.byArtist.get(artist) ?? []);
    const { words } = tasteOf(
        map,
        own.map(({ id }) => ({ id, times: liked.get(id) ?? 0, favorite: false, listed: false })),
    );
    const taste = { artists, words };
    const score = scorer(map, taste, seed);
    const reach = reachOf(map, taste);
    const alike = likenessTo(words);
    const luck = chances(seed);
    // When nobody has said who is like who, what is written on the songs does
    const goes = (song: IMapSong) => song.artists.some((one) => reach.has(one)) || alike(song.words) >= ALIKE;
    const pick = (songs: IMapSong[], scoreOf: (song: IMapSong) => number) =>
        pickSongs(
            songs.filter(({ id }) => !used.has(id)).map((song) => ({ song, score: scoreOf(song) })),
            { count: SONGS, perArtist: 5, perAlbum: 3 },
        ).map(({ song }) => song);
    const most = Math.max(...liked.values());
    const known = pick(
        [...new Set(own)].filter(({ id }) => liked.has(id)),
        ({ id }) => 0.6 * (liked.get(id)! / most) + 0.4 * luck(id),
    );
    const others = pick(
        fresh.map(({ song }) => song).filter(goes),
        score,
    );

    return Array.from({ length: SONGS }, (_, index) => [known[index], others[index]])
        .flat()
        .filter((song) => song !== undefined)
        .slice(0, SONGS);
}

function albumsIn({ songs }: IMap, liked: Map<string, number>, fresh: ICandidate[]) {
    const known = new Map<string, number>();
    const albums = new Map<string, { artist: string; scores: number[] }>();

    liked.forEach((_, id) => addTo(known, songs.get(id)!.album, 1));
    fresh.forEach(({ song: { album, artists }, score }) => {
        const one = albums.get(album);

        if (one) {
            one.scores.push(score);
        } else {
            albums.set(album, { artist: artists[0], scores: [score] });
        }
    });

    const taken = new Map<string, number>();

    return [...albums]
        .filter(([id, { scores }]) => {
            const some = known.get(id) ?? 0;

            return some / (some + scores.length) <= TRIED;
        })
        .map(([id, { artist, scores }]) => {
            const best = scores.sort((one, other) => other - one).slice(0, BEST);

            return { id, artist, worth: best.reduce((sum, score) => sum + score, 0) / best.length };
        })
        .sort((one, other) => other.worth - one.worth)
        .filter(({ artist }) => {
            addTo(taken, artist, 1);

            return taken.get(artist)! <= 2;
        })
        .slice(0, ALBUMS)
        .map(({ id }) => id);
}

/** The ones that are already known go last */
function reason({ near }: IMap, known: Map<string, number>, artist: string) {
    const others = [...(near.get(artist)?.keys() ?? [])];

    return {
        artist,
        artists: [...others.filter((one) => !known.has(one)), ...others.filter((one) => known.has(one))].slice(0, NEIGHBOURS),
    };
}

function summary({ songs }: IMap, liked: Map<string, number>) {
    const genres = new Map<string, number>();
    const decades = new Map<number, number>();

    liked.forEach((liking, id) => {
        const song = songs.get(id)!;

        song.genres.forEach((genre) => addTo(genres, genre, liking / song.genres.length));

        if (song.decade) {
            addTo(decades, song.decade, liking);
        }
    });

    return { genres: partsOf(genres), decades: partsOf(decades) };
}

/** How much of the total each one is, from 0 to 1 */
function partsOf<T>(sums: Map<T, number>) {
    const total = [...sums.values()].reduce((sum, one) => sum + one, 0);

    return [...sums]
        .sort(([, one], [, other]) => other - one)
        .slice(0, WORDS)
        .map(([word, sum]) => ({ word, part: sum / total }));
}
