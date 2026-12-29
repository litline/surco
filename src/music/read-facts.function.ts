import type { IAudioMetadata, IPicture } from 'music-metadata';

import { IQuality, ISongFacts } from './song-facts.interface';
import { splitArtists, splitTitle, uniqueNames } from './split-artists.function';
import { toName } from './strip-ads.function';

const DATE = /^((?:1\d|2\d)\d{2})(?:-(\d{2})(?:-(\d{2}))?)?/;

/** `1975-00-00` is `1975` */
function toDate(text?: string) {
    const [, year, month, day] = DATE.exec(text ?? '') ?? [];

    return year && [year, ...(Number(month) ? [month, ...(Number(day) ? [day] : [])] : [])].join('-');
}

const some = (text?: string) => text?.trim() || undefined;
const positive = (number?: number) => (number && number > 0 ? number : undefined);

/** As people say them. The rest, as the library does */
const FORMATS: [RegExp, string][] = [
    [/layer 3/i, 'MP3'],
    [/aac/i, 'AAC'],
    [/vorbis/i, 'Vorbis'],
    [/opus/i, 'Opus'],
    [/alac|apple lossless/i, 'ALAC'],
    [/flac/i, 'FLAC'],
    [/pcm/i, 'PCM'],
];

function toQuality({ codec, container, lossless, bitrate, sampleRate }: IAudioMetadata['format']): IQuality | undefined {
    const said = codec ?? container;
    const format = FORMATS.find(([pattern]) => pattern.test(said ?? ''))?.[1] ?? said;

    return format || bitrate || sampleRate
        ? {
              ...(format && { format }),
              lossless: !!lossless,
              ...(bitrate && { kbps: Math.round(bitrate / 1000) }),
              ...(sampleRate && { khz: Math.round(sampleRate / 100) / 10 }),
          }
        : undefined;
}

export function toFacts({ common, format }: Pick<IAudioMetadata, 'common' | 'format'>): ISongFacts {
    const quality = toQuality(format);
    const { title, guests } = splitTitle(common.title ?? '');
    const released = toDate(common.date) ?? toDate(common.year?.toString());
    const original = common.originalYear ?? toDate(common.originalDate)?.slice(0, 4) ?? released?.slice(0, 4);
    // Some only have the names together, and others also one by one
    const artists = common.artists && common.artists.length > 1 ? common.artists : [common.artist ?? common.artists?.[0] ?? ''];

    return {
        title: some(title),
        artists: uniqueNames([...splitArtists(artists), ...guests].flatMap((name) => toName(name) ?? [])),
        albumArtist: toName(common.albumArtist ?? common.albumArtists?.join(', ')),
        album: toName(common.album),
        released,
        year: original ? Number(original) : undefined,
        genres: uniqueNames((common.genres ?? []).flatMap((genre) => genre.split(/[;/,\0]/))),
        disc: positive(common.discNumber),
        track: positive(common.trackNumber),
        duration: positive(format.duration),
        license: some(common.license),
        compilation: !!common.compilation,
        ...(quality && { quality }),
    };
}

/** The library is only loaded when there is something to read */
const library = () => import('music-metadata');

/** Only its start is read, except in the ones that do not say how long they are */
export async function readFacts(file: Blob): Promise<ISongFacts> {
    const { parseBlob } = await library();
    const read = await parseBlob(file, { skipCovers: true });

    return toFacts(read.format.duration ? read : await parseBlob(file, { skipCovers: true, duration: true, estimateCbrDuration: true }));
}

/** The one that is inside of the song */
export async function readCover(file: Blob): Promise<Blob | undefined> {
    const { parseBlob, selectCover } = await library();
    const { common } = await parseBlob(file);
    const cover: IPicture | null = selectCover(common.picture);

    return cover ? new Blob([new Uint8Array(cover.data)], { type: cover.format }) : undefined;
}
