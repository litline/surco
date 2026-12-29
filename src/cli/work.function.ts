import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Import, ImportUpdate, SurcoApiClient } from '../package';

import { IRecord, readList, readVideo } from '../music/read-video.function';

import { Run } from './run.function';
import { IUploadOptions, upload } from './upload.function';
import { drawCover, writeRecord } from './write-record.function';
import { ImportError, ISource, YouTube } from './youtube.class';

export interface IWorkOptions extends Pick<IUploadOptions, 'connect' | 'log' | 'say'> {
    api: Pick<SurcoApiClient, 'catalog' | 'connections' | 'imports' | 'uploads'>;
    run: Run;
    /** It stops, also when it is halfway */
    signal: AbortSignal;
    wait?: (ms: number, signal: AbortSignal) => Promise<void>;
}

const SECOND = 1000;
const MINUTE = 60 * SECOND;
/** Until it asks again, when there is nothing to do */
const IDLE = 15 * SECOND;
/** Between two videos of a list */
const CALM = 3 * SECOND;
/** YouTube has said that it is too much. The rest of the line would fail too */
const BLOCKED = 30 * MINUTE;
/** So Surco knows that it is still here */
const BEAT = MINUTE;
/** Songs of a list. The rest are said in the note */
const MOST = 200;

const sleep = (ms: number, signal: AbortSignal) =>
    new Promise<void>((resolve) => {
        const end = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', end);
            resolve();
        };
        const timer = setTimeout(end, ms);

        signal.addEventListener('abort', end);

        if (signal.aborted) {
            end();
        }
    });

const statusOf = (error: unknown) => (error as { status?: number }).status;

/** Takes the links of Surco, one after another, and leaves drafts. It only ends when it is told, or when its key is not valid */
export async function work({ wait = sleep, ...options }: IWorkOptions): Promise<void> {
    const { api, log, say, signal, run } = options;

    // Without them, each link would fail
    for (const [program, version] of [
        ['yt-dlp', '--version'],
        ['ffmpeg', '-version'],
    ]) {
        await run(program, [version]).catch(() => {
            throw new Error(say('imports.worker.missing', { program }));
        });
    }

    log(say('imports.worker.ready'));

    while (!signal.aborted) {
        let one: Import | undefined;

        try {
            one = (await api.imports.next()).import;
        } catch (error) {
            // Neither the key nor its owner can do it anymore: waiting does not solve it
            if ([401, 403].includes(statusOf(error)!)) {
                throw error;
            }

            log(`✗ ${String((error as Error).message ?? error)}`);
        }

        if (!one) {
            await wait(IDLE, signal);
        } else if ((await attend(one, { ...options, wait })) === 'BLOCKED') {
            log(say('imports.worker.blocked'));
            await wait(BLOCKED, signal);
        }
    }
}

/** One link, until it ends. Returns why it failed */
async function attend({ id, url, kind }: Import, options: Required<IWorkOptions>) {
    const { api, log } = options;
    const stop = new AbortController();
    const signal = AbortSignal.any([options.signal, stop.signal]);
    const tell = async (changes: ImportUpdate) => {
        try {
            await api.imports.update(id, changes);
        } catch (error) {
            // Somebody has taken it away. If it is anything else, the next time it will know
            if (statusOf(error) === 404) {
                stop.abort();
            }

            if (changes.album || changes.state) {
                throw error;
            }
        }
    };
    const beat = setInterval(() => void tell({}), BEAT);
    const folder = await mkdtemp(join(tmpdir(), 'surco-'));

    log(`\n→ ${url}`);

    try {
        await bring({ url, kind }, folder, tell, { ...options, signal });
        await tell({ state: 'done' });
        log('✓');
    } catch (error) {
        // When it is this program that stops, somebody else will take it
        if (signal.aborted) {
            return undefined;
        }

        const code = error instanceof ImportError ? error.code : 'UNKNOWN';

        log(`✗ ${code}: ${String((error as Error).message ?? error)}`);
        await tell({ state: 'failed', error: code }).catch(() => undefined);

        return code;
    } finally {
        clearInterval(beat);
        await rm(folder, { recursive: true, force: true });
    }

    return undefined;
}

async function bring(
    { url, kind }: Pick<Import, 'kind' | 'url'>,
    folder: string,
    tell: (changes: ImportUpdate) => Promise<void>,
    options: Required<IWorkOptions>,
) {
    const { api, connect, log, run, say, signal } = options;
    const { record, sources, lost } = await collect({ url, kind }, folder, tell, options);
    const first = sources.values().next().value!;
    // The name is the one of the link: with it, Surco knows its files when they come again
    const place = join(folder, `youtube-${new URL(url).searchParams.get(kind === 'list' ? 'list' : 'v')}`);

    await tell({ title: [record.artist, record.title].filter(Boolean).join(' — ').slice(0, 500) });
    await writeRecord(record, sources, place, run, signal);

    // Without it there is still a draft
    const cover = first.image ? await drawCover(first.image, folder, run, signal).catch(() => undefined) : undefined;
    const note = [
        say(`imports.note.${kind}`, { url, channel: first.video.channel ?? first.video.uploader ?? '?' }),
        ...(record.license ? [] : [say('imports.note.license')]),
        ...(lost.length ? [say('imports.note.lost', { names: lost.join(', ') })] : []),
    ].join('\n');

    signal.throwIfAborted();

    const failed = await upload({
        ...{ api, connect, log, say, folder: place, about: { license: record.license, note } },
        made: (id) => tell({ album: { id, ...cover } }),
    });

    if (failed) {
        throw new ImportError('NOT_SENT', `${failed}`);
    }
}

interface ICollected {
    record: IRecord;
    /** By the id of its video */
    sources: Map<string, ISource>;
    /** What could not be brought. The rest is still of use */
    lost: string[];
}

async function collect(
    { url, kind }: Pick<Import, 'kind' | 'url'>,
    folder: string,
    tell: (changes: ImportUpdate) => Promise<void>,
    { log, run, signal, wait }: Required<IWorkOptions>,
): Promise<ICollected> {
    const youtube = new YouTube(run);
    const sources = new Map<string, ISource>();

    if (kind === 'video') {
        const id = new URL(url).searchParams.get('v')!;
        const source = await youtube.bring(id, join(folder, id), signal);
        const record = readVideo(source.video);

        sources.set(id, source);
        await tell({ done: record.pieces.length, total: record.pieces.length });

        return { record, sources, lost: [] };
    }

    const { title, ids } = await youtube.list(url, signal);
    const wanted = ids.slice(0, MOST);
    const lost = ids.slice(MOST);
    let reason: ImportError | undefined;

    await tell({ ...(title && { title: title.slice(0, 500) }), done: 0, total: wanted.length });

    for (const [index, id] of wanted.entries()) {
        if (index) {
            await wait(CALM, signal);
        }

        try {
            sources.set(id, await youtube.bring(id, join(folder, id), signal));
            log(`  ${index + 1}/${wanted.length} ${sources.get(id)!.video.title}`);
        } catch (error) {
            // The rest would fail too, and half a record is not what somebody asked for
            if (signal.aborted || (error as ImportError).code === 'BLOCKED') {
                throw error;
            }

            reason = error as ImportError;
            lost.push(id);
            log(`  ${index + 1}/${wanted.length} ✗ ${reason.message}`);
        }

        await tell({ done: sources.size });
    }

    if (!sources.size) {
        throw reason ?? new ImportError('UNAVAILABLE', 'The list is empty');
    }

    return { record: readList(title, [...sources.values()].map(({ video }) => video)), sources, lost };
}
