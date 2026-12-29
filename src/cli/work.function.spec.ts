import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

import { getApi, PATIO } from '@mocks/api.mock';

import type { Import, SurcoApiClient } from '../package';

import { IVideo } from '../music/read-video.function';

import { run as realRun } from './run.function';
import { getSay } from './say.function';
import { IWorkOptions, work } from './work.function';

const ONE = 'aaaaaaaaaaa';
const TWO = 'bbbbbbbbbbb';
const LIST = 'https://www.youtube.com/playlist?list=PLabcdefghijk';
const VIDEO = `https://www.youtube.com/watch?v=${ONE}`;

type Videos = Record<string, Error | Partial<IVideo>>;

/** Everything except YouTube, and `ffmpeg`, which only leaves a file where it is told */
function getWorker(links: Partial<Import>[], videos: Videos, { ids = Object.keys(videos), title = 'El patio' } = {}) {
    const api = getApi();
    const lines: string[] = [];
    const stop = new AbortController();
    const waited: number[] = [];
    const ffmpeg: string[][] = [];
    const asked: string[][] = [];
    const line = links.map((link, index) => ({ id: `import-${index}`, kind: 'video', url: VIDEO, state: 'working', ...link }));
    let files = 0;

    api.imports.next.mockImplementation(async () => {
        const one = line.shift();

        if (!one) {
            stop.abort();
        }

        return { import: one as Import | undefined };
    });
    api.imports.update.mockResolvedValue(undefined);
    api.uploads.create.mockImplementation(
        async ({ size }) => ({ id: `file-${++files}`, token: 'token', partSize: 1024, size, parts: [] }) as never,
    );
    api.uploads.complete.mockResolvedValue(undefined);
    api.catalog.create.mockResolvedValue({ ...PATIO, id: 'album' });

    const run: IWorkOptions['run'] = vi.fn(async (program, args, signal) => {
        signal?.throwIfAborted();

        if (args.length === 1) {
            return '1.0';
        }

        if (program === 'ffmpeg') {
            ffmpeg.push(args);
            writeFileSync(args.at(-1)!, args.at(-1)!);

            return '';
        }

        asked.push(args);

        if (args.includes('--flat-playlist')) {
            return JSON.stringify({ title, entries: [...ids.map((id) => ({ id })), null, { id: '--exec' }] });
        }

        const id = args.at(-1)!.slice(-11);
        const video = videos[id];

        if (video instanceof Error) {
            throw video;
        }

        const place = args[args.indexOf('--output') + 1].replace('%(ext)s', '');
        mkdirSync(dirname(place), { recursive: true });
        writeFileSync(`${place}info.json`, JSON.stringify({ id, title: id, channel: 'Triana', ...video }));
        writeFileSync(`${place}m4a`, 'sound');
        writeFileSync(`${place}webp`, 'image');

        return '';
    });
    const options: IWorkOptions = {
        ...{ api: api as unknown as SurcoApiClient, run, signal: stop.signal, say: getSay('es') },
        log: (text) => void lines.push(text),
        wait: async (ms) => void waited.push(ms),
        connect: async () => ({
            put: async () => undefined,
            get: async () => new Uint8Array(),
            roundTrip: async () => undefined,
            close: () => {},
        }),
    };
    const updates = () => api.imports.update.mock.calls.map(([, changes]) => changes);

    return { options, api, lines, waited, ffmpeg, asked, run, stop, updates };
}

describe('surco work', () => {
    it('should cut a video in its songs, and leave a draft', async () => {
        const { options, api, ffmpeg, asked, updates } = getWorker([{}], {
            [ONE]: {
                ...{ title: 'Triana - El patio (1975) [Full Album]', duration: 900 },
                description: '00:00 Abre la puerta\n09:48 Luminosa mañana',
            },
        });
        await work(options);

        expect(asked[0].slice(-2)).toStrictEqual(['--', VIDEO]);
        expect(ffmpeg[0]).toContain('album_artist=Triana');
        expect(ffmpeg[0]).toContain('title=Abre la puerta');
        expect(ffmpeg[0].join(' ')).toContain('-to 588 -i');
        expect(ffmpeg[1].join(' ')).toContain('-ss 588 -i');
        expect(ffmpeg[1].at(-1)).toMatch(/youtube-aaaaaaaaaaa\/02 - Luminosa mañana\.m4a$/);
        expect(api.catalog.create).toHaveBeenCalledOnce();
        expect(api.catalog.create.mock.calls[0][0].note).toContain(`Traído de ${VIDEO}, del canal Triana.`);
        expect(api.catalog.create.mock.calls[0][0].note).toContain('compruébalo antes de publicar');
        expect(updates()).toContainEqual({ album: { id: 'album', small: expect.any(String), large: expect.any(String) } });
        expect(updates()).toContainEqual({ title: 'Triana — El patio' });
        expect(updates().at(-1)).toStrictEqual({ state: 'done' });
        // Nothing stays in this machine
        expect(() => readdirSync(dirname(ffmpeg[0].at(-1)!))).toThrow('ENOENT');
    });

    it('should bring a list, calmly, and say what is missing', async () => {
        const { options, api, waited, updates } = getWorker([{ kind: 'list', url: LIST }], {
            [ONE]: { track: 'Abre la puerta', artist: 'Triana', license: 'Creative Commons Attribution license (reuse allowed)' },
            [TWO]: new Error('ERROR: [youtube] bbb: Private video. Sign in if you have been granted access'),
        });
        await work(options);

        const [draft] = api.catalog.create.mock.calls[0];
        expect(draft).toMatchObject({ license: 'Creative Commons Attribution license (reuse allowed)' });
        expect(draft.note).toContain(`No se han podido traer: ${TWO}`);
        expect(draft.note).toContain(`Traído de la lista ${LIST}.`);
        expect(draft.note).not.toContain('compruébalo');
        expect(waited[0]).toBe(3000);
        expect(updates()).toContainEqual({ title: 'El patio', done: 0, total: 2 });
        expect(updates().at(-1)).toStrictEqual({ state: 'done' });
    });

    it('should say why it can not, and go on with the next one', async () => {
        const reasons: [string, string][] = [
            ['Sign in to confirm you’re not a bot', 'BLOCKED'],
            ['Private video. Sign in if you have been granted access', 'SIGN_IN'],
            ['Video unavailable', 'UNAVAILABLE'],
            ['Something new', 'UNKNOWN'],
        ];

        for (const [message, error] of reasons) {
            const { options, api, updates, waited } = getWorker([{}, {}], { [ONE]: new Error(message) });
            await work(options);

            expect(updates()).toStrictEqual([
                { state: 'failed', error },
                { state: 'failed', error },
            ]);
            expect(api.catalog.create).not.toHaveBeenCalled();
            // YouTube is left alone for a while
            expect(waited.includes(30 * 60_000)).toBe(error === 'BLOCKED');
        }
    });

    it('should fail when nothing of a list is there, or something does not arrive', async () => {
        const empty = getWorker([{ kind: 'list', url: LIST }], {});
        await work(empty.options);
        expect(empty.updates().at(-1)).toStrictEqual({ state: 'failed', error: 'UNAVAILABLE' });

        const broken = getWorker([{}], { [ONE]: {} });
        broken.api.catalog.create.mockRejectedValue(new Error('Not now'));
        await work(broken.options);
        expect(broken.updates().at(-1)).toStrictEqual({ state: 'failed', error: 'NOT_SENT' });
    });

    it('should leave it when somebody takes it away', async () => {
        const { options, api, updates } = getWorker([{ kind: 'list', url: LIST }], { [ONE]: {}, [TWO]: {} });
        api.imports.update.mockRejectedValue(Object.assign(new Error('Link not found'), { status: 404 }));
        await work(options);

        expect(updates()).toHaveLength(1);
        expect(api.catalog.create).not.toHaveBeenCalled();
    });

    it('should not start without its programs, nor go on without its key', async () => {
        const { options, api, lines } = getWorker([], {});

        await expect(work({ ...options, run: () => Promise.reject(new Error('ENOENT')) })).rejects.toThrow('yt-dlp');
        api.imports.next.mockRejectedValueOnce(new Error('Surco is down'));
        api.imports.next.mockRejectedValueOnce(Object.assign(new Error('No session'), { status: 401 }));
        await expect(work(options)).rejects.toThrow('No session');
        expect(lines.join()).toContain('Surco is down');
    });

    it('should run a program, and say how it failed', async () => {
        await expect(realRun(process.execPath, ['-e', 'console.log(process.argv[1])', '$(ls); "a"'])).resolves.toBe('$(ls); "a"\n');
        await expect(realRun(process.execPath, ['-e', 'console.error("No"); process.exit(3)'])).rejects.toThrow('No');
        await expect(realRun('surely-not-here', [])).rejects.toThrow('ENOENT');
    });
});
