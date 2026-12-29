import { mkdir, readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Import } from '../package';

import { IVideo } from '../music/read-video.function';

import { Run } from './run.function';

export type Failure = NonNullable<Import['error']>;

/** Why a link could not be brought, in a way that the screens can tell */
export class ImportError extends Error {
    constructor(
        public readonly code: Failure,
        message: string,
    ) {
        super(message);
        this.name = 'ImportError';
    }
}

export interface ISource {
    video: IVideo;
    /** Its sound, as it came */
    audio: string;
    image?: string;
}

/** Seconds. A mix of a whole night is not a record */
const LONGEST = 5 * 3600;
/**
 * AAC first: it sounds in every device that Surco has, and nothing has to be written again. Opus sounds a bit better, but
 * not in all of them
 */
const FORMAT = 'bestaudio[ext=m4a]/bestaudio';
const FIXED = [
    // Neither what this machine has written for its owner, nor anything of the account of anybody
    ...['--ignore-config', '--no-cookies', '--no-warnings', '--no-progress'],
    // YouTube needs one, and this one is already here
    ...['--js-runtimes', `node:${process.execPath}`],
    // Slowly: it is a server of others
    ...['--sleep-requests', '1'],
];

const REASONS: [RegExp, Failure][] = [
    [/not a bot|too many requests|HTTP Error 429|rate.?limit/i, 'BLOCKED'],
    [/sign in|log ?in|members.only|private|confirm your age/i, 'SIGN_IN'],
    [/unavailable|not available|removed|terminated|does not exist|blocked it|premieres|live event/i, 'UNAVAILABLE'],
];

const toError = (error: unknown) => {
    const text = String((error as Error).message ?? error);

    return new ImportError(REASONS.find(([pattern]) => pattern.test(text))?.[1] ?? 'UNKNOWN', text);
};

/** The only one that knows `yt-dlp`. The links are always the ones that `readLink` writes */
export class YouTube {
    constructor(private readonly run: Run) {}

    /** What there is in a list, without asking for each one */
    public async list(url: string, signal?: AbortSignal): Promise<{ title: string; ids: string[] }> {
        const text = await this.ask(['--flat-playlist', '--dump-single-json', '--', url], signal);
        const { title, entries = [] } = JSON.parse(text) as { title?: string; entries?: ({ id?: string } | null)[] };
        const ids = entries.flatMap((entry) => (/^[\w-]{11}$/.test(entry?.id ?? '') ? [entry!.id!] : []));

        return { title: title ?? '', ids: [...new Set(ids)] };
    }

    /** Leaves a video in a folder of its own */
    public async bring(id: string, folder: string, signal?: AbortSignal): Promise<ISource> {
        await mkdir(folder, { recursive: true });
        await this.ask(
            [
                ...['--no-playlist', '--format', FORMAT, '--write-info-json', '--write-thumbnail'],
                // What does not meet it is not an error for `yt-dlp`: it leaves nothing
                ...['--match-filters', `!is_live & duration<=?${LONGEST}`],
                ...['--output', join(folder, 'source.%(ext)s'), '--', `https://www.youtube.com/watch?v=${id}`],
            ],
            signal,
        );

        const names = (await readdir(folder)).filter((name) => name.startsWith('source.'));
        const find = (pattern: RegExp) => names.find((name) => pattern.test(name));
        const [said, audio, image] = [find(/\.info\.json$/), find(/\.(m4a|webm|mp4|opus|ogg)$/), find(/\.(jpe?g|png|webp)$/)];

        if (!said || !audio) {
            throw new ImportError('TOO_LONG', `${id} is live, or too long`);
        }

        return {
            video: { ...(JSON.parse(await readFile(join(folder, said), 'utf8')) as IVideo), id },
            audio: join(folder, audio),
            ...(image && { image: join(folder, image) }),
        };
    }

    private async ask(args: string[], signal?: AbortSignal) {
        try {
            return await this.run('yt-dlp', [...FIXED, ...args], signal);
        } catch (error) {
            throw toError(error);
        }
    }
}
