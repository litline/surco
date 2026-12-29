import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import { keyOf } from './key-of.function';
import { sayQuality } from './say-quality.function';
import { bareName, compareWithFile, titleOfFile } from './title-of-file.function';

export type WarningCode =
    | 'gap'
    | 'names'
    | 'noTrack'
    | 'quality'
    | 'released'
    | 'repeatedSong'
    | 'repeatedTrack'
    | 'years';

export interface IWarning {
    code: WarningCode;
    /** What it is about: numbers of songs, or their names */
    what: string;
}

type Checked = Partial<Pick<IAlbumDraft, 'artist' | 'title' | 'type' | 'years'>> & {
    songs: (Pick<ISongDraft, 'disc' | 'title' | 'track'> & Partial<ISongDraft>)[];
};

/** Under these, somebody can hear it */
const KBPS = 128;
const KHZ = 44.1;
/** Names that are written. The rest are only counted */
const SOME = 3;

const between = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

const isPoor = ({ quality }: Partial<ISongDraft>) =>
    !!quality && ((!quality.lossless && (quality.kbps ?? KBPS) < KBPS) || (quality.khz ?? KHZ) < KHZ);

/** Titles that nobody has written by hand, and that are not what their files say: `sol → Sol de invierno` */
function findNames({ songs, artist = '', title = '' }: Checked) {
    return songs.flatMap((song) => {
        if (!song.raw || song.auto?.title !== song.title) {
            return [];
        }

        const { artists, track } = song;
        const file = titleOfFile(bareName(song.fileName ?? ''), { artist, title, artists, track })?.title;

        return file && compareWithFile(song.title, file, song.raw.title) ? `${song.title} → ${file}` : [];
    });
}

/** The years of its songs, the most said first. In a record of many, each one has its own */
function findYears({ songs, type }: Checked) {
    const times = new Map<number, number>();

    songs.forEach(({ year }) => year && times.set(year, (times.get(year) ?? 0) + 1));

    return type === 'compilation' || times.size < 2
        ? []
        : [...times].sort(([, a], [, b]) => b - a).map(([year, count]) => `${year} (${count})`);
}

/** The first ones, and how many more there are */
const shorten = (names: string[]) =>
    names.length > SOME + 1 ? [...names.slice(0, SOME), `+${names.length - SOME}`] : names;

/** What looks like a mistake. Nothing of this stops anybody: some records are like that */
export function findWarnings(album: Checked): IWarning[] {
    const { songs, years } = album;
    const warnings: IWarning[] = [];
    const add = (code: WarningCode, found: (number | string)[]) => {
        if (found.length) {
            warnings.push({ code, what: found.join(', ') });
        }
    };
    const discs = new Map<number, number[]>();

    songs.forEach(({ disc, track }) => discs.set(disc, [...(discs.get(disc) ?? []), ...(track ? [track] : [])]));

    const name = (disc: number, track: number) => (discs.size > 1 ? `${disc}-${track}` : track);
    const twice = <T>(values: T[]) => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];

    add('released', years ? [years.folder, years.songs] : []);
    add('years', findYears(album));
    add('names', shorten(findNames(album)));

    if (songs.length > 1) {
        add(
            'noTrack',
            songs.filter(({ track }) => !track).map(({ title }) => title),
        );
    }

    const all = [...discs].sort(([a], [b]) => a - b);

    add(
        'repeatedTrack',
        all.flatMap(([disc, tracks]) => twice(tracks).map((track) => name(disc, track))),
    );
    add(
        'gap',
        // One song alone can be any of its record
        all.flatMap(([disc, tracks]) =>
            tracks.length > 1
                ? between(1, Math.max(...tracks)).flatMap((track) => (tracks.includes(track) ? [] : name(disc, track)))
                : [],
        ),
    );
    add(
        'repeatedSong',
        songs
            .filter(({ title, duration }, index) =>
                songs
                    .slice(0, index)
                    .some(
                        (other) =>
                            keyOf(other.title) === keyOf(title) &&
                            Math.abs((other.duration ?? 0) - (duration ?? 0)) < 2,
                    ),
            )
            .map(({ title }) => title),
    );
    add('quality', shorten(songs.filter(isPoor).map(({ title, quality }) => `${title} (${sayQuality(quality!)})`)));

    return warnings;
}
