import { keyOf } from './key-of.function';
import { IMark, nameSongs, readTracklist } from './read-tracklist.function';
import { splitArtists } from './split-artists.function';
import { stripAds } from './strip-ads.function';

/** Of all that `yt-dlp` says of a video, what is of use here */
export interface IVideo {
    id: string;
    title: string;
    channel?: string | null;
    uploader?: string | null;
    description?: string | null;
    duration?: number | null;
    license?: string | null;
    chapters?: { start_time: number; title?: string | null }[] | null;
    /** Only in the ones that come from a record company */
    track?: string | null;
    artist?: string | null;
    artists?: string[] | null;
    album?: string | null;
    release_year?: number | null;
}

export interface IPiece {
    /** In which video it is */
    video: string;
    title: string;
    artists: string[];
    /** Seconds. Without them, it is all of it */
    start?: number;
    end?: number;
}

/** What comes out of a link: always one record */
export interface IRecord {
    title: string;
    /** Nothing when it is of many */
    artist?: string;
    released?: string;
    license?: string;
    pieces: IPiece[];
}

const DASH = /\s+[-–—|]\s+/;
const YEAR = /\s*[([]\s*((?:19|20)\d{2})\s*[)\]]/;
const ONLY_YEAR = /^(?:19|20)\d{2}$/;
/** `(Full Album)`, `[Disco completo]` */
const WHOLE =
    /\s*[([]?\s*\b(?:(?:full|complete|whole)\s+(?:album|lp|ep|cd|record)|(?:[aá]lbum|disco|cd|lp|ep|maqueta|mixtape)\s+(?:completo|completa|entero|full))\b\s*[)\]]?/gi;
/** What YouTube Music puts before the name of a record */
const KIND = /^(?:album|[aá]lbum|single|sencillo|ep)\s+[-–]\s+/i;
const CHANNEL = /\s+-\s+(?:topic|tema)$|\s*vevo$|\s+(?:official|oficial)(?:\s+channel)?$|^canal\s+oficial\s+(?:de\s+)?/gi;
/** `yt-dlp` calls like this what is before the first one */
const NO_NAME = /^<untitled chapter \d+>$/i;
const GUEST = /\s+(?:feat|ft|featuring)\b\.?\s+([^()[\]]+)$/i;
const QUOTES = /^["“”«']+(.+?)["“”»']+$/;

const some = (text?: string | null) => text?.trim() || undefined;
const tidy = (text: string) => text.trim().replace(QUOTES, '$1').trim();
/** As the songs of any other place say it, so it is understood the same way */
const withGuest = (title: string) => tidy(title.replace(GUEST, ' (feat. $1)'));
const channelOf = ({ channel, uploader }: IVideo) => some((channel ?? uploader ?? '').replace(CHANNEL, ''));

/** `Triana - El patio (1975) [Disco completo]` */
export function readRecordName(text: string): { title: string; artist?: string; released?: string } {
    const clean = stripAds(text.replace(KIND, '').replace(WHOLE, ' ')).trim();
    const pieces = clean.replace(YEAR, ' ').split(DASH).map(tidy).filter(Boolean);
    const words = pieces.filter((piece) => !ONLY_YEAR.test(piece));
    const released = YEAR.exec(clean)?.[1] ?? (words.length ? pieces.find((piece) => ONLY_YEAR.test(piece)) : undefined);
    const [artist, ...rest] = words;

    return {
        ...(rest.length ? { artist, title: rest.join(' - ') } : { title: artist ?? text.trim() }),
        ...(released && { released }),
    };
}

/** A video that is a song. `said`: it is known who sings, and it is not only whose is the channel */
function readSong(video: IVideo): { title: string; artists: string[]; said: boolean } {
    const known = video.artists?.length ? video.artists : some(video.artist)?.split(/,\s+/);

    if (some(video.track) && known) {
        return { title: withGuest(video.track!), artists: splitArtists(known), said: true };
    }

    const [first, ...rest] = stripAds(video.title).split(DASH).map(tidy).filter(Boolean);
    const channel = channelOf(video);

    if (!rest.length) {
        return { title: withGuest(first ?? video.title), artists: channel ? [channel] : [], said: false };
    }

    // `Abre la puerta - Triana`, in the channel of Triana
    const isBehind = !!channel && keyOf(rest.at(-1)!) === keyOf(channel) && keyOf(first) !== keyOf(channel);

    return isBehind
        ? { title: withGuest([first, ...rest.slice(0, -1)].join(' - ')), artists: [channel], said: true }
        : { title: withGuest(rest.join(' - ')), artists: splitArtists([first]), said: true };
}

/** The name that all of them have, if there is only one */
function shared(names: (string | null | undefined)[]) {
    const keys = new Set(names.map((name) => keyOf(name ?? '')));

    return keys.size === 1 ? some(names[0]) : undefined;
}

/** The songs that a video says that it has: with its chapters, or in what is written under it. The one that says more */
function marksOf({ chapters, description, duration }: IVideo): IMark[] {
    const written = readTracklist(description ?? '', duration ?? undefined);
    const marked = (chapters ?? []).flatMap(({ start_time: start, title }) =>
        some(title) && !NO_NAME.test(title!) ? [{ start, text: title!.trim() }] : [],
    );

    return marked.length > written.length && marked.length > 1 ? marked : written;
}

/** A video alone: one song, or a whole record */
export function readVideo(video: IVideo): IRecord {
    const marks = marksOf(video);
    const license = some(video.license);

    if (!marks.length) {
        const { title, artists } = readSong(video);

        return {
            title: some(video.album) ?? title,
            artist: artists[0],
            released: video.release_year?.toString(),
            license,
            pieces: [{ video: video.id, title, artists }],
        };
    }

    const { title, artist, released } = readRecordName(video.title);
    const songs = nameSongs(marks.map(({ text }) => stripAds(text)), artist);
    const singers = songs.map(({ artist: singer }) => (singer ? splitArtists([singer]) : undefined));
    const one = shared(singers.map((names) => names?.[0]));
    // Who puts it there is not who sings, but nobody else says it
    const own = artist ?? channelOf(video);
    const owner = one ?? (singers.some(Boolean) ? undefined : own);

    return {
        ...{ title, license },
        artist: owner,
        released: released ?? video.release_year?.toString(),
        pieces: songs.map(({ title: name }, index) => ({
            ...{ video: video.id, title: withGuest(name), artists: singers[index] ?? (own ? [own] : []) },
            ...{ start: marks[index].start, end: marks[index + 1]?.start },
        })),
    };
}

/** A list, where each video is a song */
export function readList(name: string, videos: IVideo[]): IRecord {
    const { title, artist: named, released } = readRecordName(name);
    const songs = videos.map(readSong);
    // Nobody says who sings, except the name of the list
    const isNamed = !!named && songs.every(({ said }) => !said);
    const artists = songs.map((song) => (isNamed ? [named] : song.artists));

    return {
        title: shared(videos.map(({ album }) => album)) ?? title,
        artist: shared(artists.map(([first]) => first)),
        released: released ?? shared(videos.map(({ release_year: year }) => year?.toString())),
        license: shared(videos.map(({ license }) => license)),
        pieces: songs.map((song, index) => ({ video: videos[index].id, title: song.title, artists: artists[index] })),
    };
}
