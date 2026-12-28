import { IAlbumDraft } from './album-draft.interface';
import { keyOf } from './key-of.function';

export interface IWarning {
    code: 'gap' | 'noTrack' | 'repeatedSong' | 'repeatedTrack';
    /** What it is about: numbers of songs, or their names */
    what: string;
}

const between = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, index) => from + index);

/** What looks like a mistake. Nothing of this stops anybody: some records are like that */
export function findWarnings({ songs }: Pick<IAlbumDraft, 'songs'>): IWarning[] {
    const warnings: IWarning[] = [];
    const add = (code: IWarning['code'], found: (number | string)[]) => {
        if (found.length) {
            warnings.push({ code, what: found.join(', ') });
        }
    };
    const discs = new Map<number, number[]>();

    songs.forEach(({ disc, track }) => discs.set(disc, [...(discs.get(disc) ?? []), ...(track ? [track] : [])]));

    const name = (disc: number, track: number) => (discs.size > 1 ? `${disc}-${track}` : track);
    const twice = <T>(values: T[]) => [...new Set(values.filter((value, index) => values.indexOf(value) !== index))];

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

    return warnings;
}
