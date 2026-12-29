import { mkdir, readFile, utimes } from 'node:fs/promises';
import { extname, join } from 'node:path';

import { IPiece, IRecord } from '../music/read-video.function';

import { Run } from './run.function';
import { ISource } from './youtube.class';

/** Always the same one: the same link gives the same files, and what is already here is not uploaded again */
const ONCE = new Date('2005-04-23T00:00:00Z');
const LONG_NAME = 100;
/** The same sizes and quality as `shrink-cover.function.ts` */
const SIZES = { small: 96, large: 512 };
const WEBP = '75';
const QUIET = ['-nostdin', '-hide_banner', '-loglevel', 'error', '-y'];

/** Nothing of a title can be another folder */
// eslint-disable-next-line no-control-regex
const toFileName = (text: string) => text.replace(/[/\\:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, LONG_NAME);

const tagsOf = ({ title, artist, released }: IRecord, piece: IPiece, track: number, total: number) =>
    Object.entries({
        title: piece.title,
        artist: piece.artists.join('; ') || '?',
        album: title,
        ...(artist ? { album_artist: artist } : { album_artist: 'Various Artists', compilation: '1' }),
        ...(released && { date: released }),
        // A song alone has no number
        ...(total > 1 && { track: `${track}/${total}` }),
    }).flatMap(([name, value]) => ['-metadata', `${name}=${value}`]);

/** Its songs, each one in a file with its labels. The sound is only cut: nothing is written again, so nothing is lost */
export async function writeRecord(record: IRecord, sources: Map<string, ISource>, folder: string, run: Run, signal?: AbortSignal) {
    const { pieces } = record;
    const digits = Math.max(2, String(pieces.length).length);

    await mkdir(folder, { recursive: true });

    for (const [index, piece] of pieces.entries()) {
        const { audio } = sources.get(piece.video)!;
        const number = String(index + 1).padStart(digits, '0');
        // Ogg has everything that is not AAC
        const type = /^\.(m4a|mp4)$/.test(extname(audio)) ? 'm4a' : 'ogg';
        const file = join(folder, `${number} - ${toFileName(piece.title) || number}.${type}`);

        await run(
            'ffmpeg',
            [
                ...[...QUIET, ...(piece.start ? ['-ss', `${piece.start}`] : [])],
                ...(piece.end ? ['-to', `${piece.end}`] : []),
                ...['-i', audio, '-map', '0:a:0', '-map_metadata', '-1', '-map_chapters', '-1', '-c', 'copy'],
                ...[...tagsOf(record, piece, index + 1, pieces.length), '-fflags', '+bitexact', file],
            ],
            signal,
        );
        await utimes(file, ONCE, ONCE);
    }
}

/** The center of the image, as a square: around it, the ones of YouTube only have what fills them */
export async function drawCover(image: string, folder: string, run: Run, signal?: AbortSignal) {
    const draw = async (name: string, size: number) => {
        const file = join(folder, `${name}.webp`);
        const filter = `crop='min(iw,ih)':'min(iw,ih)',scale='min(${size},iw)':-1:flags=lanczos`;

        await run('ffmpeg', [...QUIET, '-i', image, '-frames:v', '1', '-vf', filter, '-c:v', 'libwebp', '-quality', WEBP, file], signal);

        return (await readFile(file)).toString('base64');
    };

    return { small: await draw('small', SIZES.small), large: await draw('large', SIZES.large) };
}
