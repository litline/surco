import { mkdir, mkdtemp, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { getApi, getPeople, PATIO } from '@mocks/api.mock';

import { SurcoApiClient } from '../package';

import { readFolder } from './read-folder.function';
import { getSay } from './say.function';
import { IUploadOptions, upload } from './upload.function';

describe('surco upload', () => {
    let folder: string;

    const write = async (path: string, content = path) => {
        await mkdir(join(folder, path, '..'), { recursive: true });
        await writeFile(join(folder, path), content);
    };
    const getOptions = (changes: Partial<IUploadOptions> = {}) => {
        const api = getApi();
        const lines: string[] = [];
        const arrived: string[] = [];
        let count = 0;

        api.uploads.create.mockImplementation(
            async ({ size }) =>
                ({ id: `file-${++count}`, token: `token-${count}`, partSize: 1024, size, parts: [] }) as never,
        );
        api.uploads.complete.mockResolvedValue(undefined);
        api.catalog.create.mockResolvedValue({ ...PATIO, id: 'album' });

        return {
            ...{ api, lines, arrived },
            options: {
                ...{ api: api as unknown as SurcoApiClient, folder, say: getSay('es_ES.UTF-8') },
                log: (text: string) => void lines.push(text),
                connect: async () => ({
                    put: async (_: unknown, data: Uint8Array) => void arrived.push(new TextDecoder().decode(data)),
                    get: async () => new Uint8Array(),
                    roundTrip: async () => undefined,
                    close: () => {},
                }),
                ...changes,
            },
        };
    };

    beforeEach(async () => {
        folder = join(await mkdtemp(join(tmpdir(), 'surco-')), 'Extremoduro');
        await write('1996 - Agíla/01 - Buscando una luna.mp3');
        await write('1996 - Agíla/03 - Sucede.mp3');
    });
    afterEach(() => rm(join(folder, '..'), { recursive: true }));

    it('should read a folder as a browser does', async () => {
        await write('.hidden/01.mp3');
        await write('notes.txt');
        await symlink('/etc', join(folder, 'link'));
        const files = await readFolder(folder, (name) => name.endsWith('.mp3'));

        expect(files.map(({ file, path }) => `${path}/${file.name}`)).toStrictEqual([
            'Extremoduro/1996 - Agíla/01 - Buscando una luna.mp3',
            'Extremoduro/1996 - Agíla/03 - Sucede.mp3',
        ]);
        await expect(files[1].file.text()).resolves.toBe('1996 - Agíla/03 - Sucede.mp3');
    });

    it('should bring the songs and leave a draft', async () => {
        const { options, api, lines, arrived } = getOptions();

        await expect(upload(options)).resolves.toBe(0);
        expect(api.catalog.create).toHaveBeenCalledOnce();
        expect(api.catalog.create.mock.calls[0][0]).toMatchObject({
            ...{ title: 'Agíla', artist: 'Extremoduro' },
            songs: [
                { id: 'file-1', title: 'Buscando una luna', track: 1 },
                { id: 'file-2', title: 'Sucede', track: 3 },
            ],
        });
        expect(api.catalog.create.mock.calls[0][0]).not.toHaveProperty('aliases');
        expect(api.catalog.setState).not.toHaveBeenCalled();
        expect(arrived.sort()).toStrictEqual(['1996 - Agíla/01 - Buscando una luna.mp3', '1996 - Agíla/03 - Sucede.mp3']);
        expect(api.uploads.complete).toHaveBeenCalledTimes(2);
        expect(lines.join('\n')).toContain('Pistas que faltan: 2');
        expect(lines.at(-1)).toContain('Borradores creados: 1');
    });

    it('should only say what it would do', async () => {
        const { options, api, lines } = getOptions({ dry: true });

        await expect(upload(options)).resolves.toBe(0);
        expect(api.uploads.create).not.toHaveBeenCalled();
        expect(api.catalog.create).not.toHaveBeenCalled();
        expect(lines.at(-1)).toContain('No se ha subido nada');
    });

    it('should go on with what was left halfway, without making it again', async () => {
        const { options, api } = getOptions();
        const album = { id: 'album', title: 'Agíla' };
        api.uploads.known.mockResolvedValue([
            { index: 0, id: 'file-8', state: 'arrived', album },
            { index: 1, id: 'file-9', state: 'arriving', album },
        ]);

        await expect(upload(options)).resolves.toBe(0);
        expect(api.catalog.create).not.toHaveBeenCalled();
        expect(api.uploads.create).toHaveBeenCalledOnce();
        expect(api.uploads.create.mock.calls[0][0]).toMatchObject({ name: '03 - Sucede.mp3' });
    });

    it('should say what could not be done, and go on with the rest', async () => {
        await write('1992 - Deltoya/01 - Sol de invierno.mp3');
        await write('broken.zip');
        const { options, api, lines } = getOptions();
        api.catalog.create.mockRejectedValueOnce(new Error('Not now')).mockResolvedValueOnce(PATIO);

        await expect(upload(options)).resolves.toBe(2);
        expect(api.catalog.create).toHaveBeenCalledTimes(2);
        expect(lines.join('\n')).toContain('Not now');
        expect(lines.join('\n')).toContain('No se han podido abrir: broken.zip');
    });

    it('should leave for later who an artist is, when several have its name', async () => {
        const { options, api, lines } = getOptions();
        api.catalog.vocabulary.mockResolvedValue({
            ...{ artists: [], aliases: [], genres: [], moods: [], tags: [], suggestions: false },
            people: getPeople({ name: 'Extremoduro', songs: 9 }, { name: 'Extremoduro', detail: 'Chile' }),
        });

        await expect(upload(options)).resolves.toBe(0);
        expect(api.catalog.create.mock.calls[0][0]).toMatchObject({
            artist: { id: 'extremoduro', unsure: true },
            songs: [{ artists: [{ id: 'extremoduro', unsure: true }] }, {}],
        });
        expect(api.catalog.create.mock.calls[0][0].note).toBeUndefined();
        expect(lines.join('\n')).toContain('Hay varios artistas que se llaman así: Extremoduro');
    });

    it('should speak as the screens do', () => {
        expect(getSay('en_US')('uploads.opening', { name: 'a.zip' })).toBe('Opening a.zip');
        expect(getSay()('nothing.like.this')).toBe('nothing.like.this');
    });
});
