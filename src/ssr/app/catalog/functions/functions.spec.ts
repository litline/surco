import { PATIO } from '@mocks/api.mock';

import { findMistakes, toCreate, toDraft, toUpdate } from './album-form.function';
import { folderOf, pickFiles } from './pick-files.function';
import { shrinkCover } from './shrink-cover.function';

describe('form of a record', () => {
    const draft = toDraft(PATIO);

    it('should show what there is, and give it back the same', () => {
        expect(draft).toMatchObject({ artist: 'Triana', released: '1975', license: '', credits: '' });
        expect(draft.songs[0]).toMatchObject({ key: 'one', fileName: '01.flac', artists: ['Triana'], duration: 588 });
        expect(toUpdate(draft)).toMatchObject({ title: 'El patio', released: '1975', license: null, credits: null });
        expect(toUpdate(draft).songs![0]).toStrictEqual({
            ...{ id: 'one', title: 'Abre la puerta', artists: ['Triana'], disc: 1, track: 1, year: undefined },
            ...{ genres: ['Rock'], moods: [], tags: [] },
        });
        expect(toUpdate({ ...draft, songs: [] })).not.toHaveProperty('songs');
    });

    it('should create it without what is empty', () => {
        const created = toCreate({ ...draft, title: ' El patio ', released: '' }, ['a', 'b']);

        expect(created).toMatchObject({ title: 'El patio', songs: [{ id: 'a' }, { id: 'b' }] });
        expect(Object.keys(created)).toStrictEqual(['title', 'artist', 'type', 'songs']);
        expect(toCreate({ ...draft, license: 'CC', credits: 'Gonzalo' }, ['a', 'b'], 'other')).toMatchObject({
            ...{ released: '1975', license: 'CC', credits: 'Gonzalo', albumId: 'other' },
        });
    });

    it('should say what can not be saved', () => {
        expect(findMistakes(draft)).toStrictEqual([]);
        expect(findMistakes({ ...draft, released: '1975-04-14' })).toStrictEqual([]);
        expect(
            findMistakes({
                ...{ ...draft, title: ' ', artist: '', released: 'April' },
                songs: [{ ...draft.songs[0], artists: [] }],
            }),
        ).toStrictEqual(['title', 'artist', 'released', 'songs']);
    });
});

describe('pickFiles', () => {
    const open = vi.spyOn(HTMLInputElement.prototype, 'click').mockImplementation(() => {});
    const input = () => document.querySelector<HTMLInputElement>('input[type=file]')!;

    it('should give the files with their folders', async () => {
        const file = new File([''], '01.flac');
        Object.defineProperty(file, 'webkitRelativePath', { value: 'Triana/El patio/01.flac' });
        const picked = pickFiles({ folder: true });
        expect(open).toHaveBeenCalledOnce();
        expect(input()).toMatchObject({ webkitdirectory: true, multiple: true });
        Object.defineProperty(input(), 'files', { value: [file] });
        input().dispatchEvent(new Event('change'));

        await expect(picked).resolves.toStrictEqual([{ file, path: 'Triana/El patio' }]);
        expect(input()).toBeNull();
        expect(folderOf('01.flac')).toBe('');
    });

    it('should give nothing when nobody chooses', async () => {
        const picked = pickFiles({ accept: 'image/*', multiple: false });
        expect(input()).toMatchObject({ accept: 'image/*', multiple: false });
        input().dispatchEvent(new Event('cancel'));

        await expect(picked).resolves.toStrictEqual([]);
    });
});

describe('shrinkCover', () => {
    const drawImage = vi.fn();
    const close = vi.fn();
    const toBlob = vi.spyOn(HTMLCanvasElement.prototype, 'toBlob');

    beforeEach(() => {
        vi.stubGlobal('createImageBitmap', async () => ({ width: 300, height: 200, close }));
        vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ drawImage } as never);
        toBlob.mockImplementation((done, type) => done(new Blob(['drawn'], { type })));
    });
    afterEach(() => vi.unstubAllGlobals());

    it('should take the center of the image, in two sizes', async () => {
        await expect(shrinkCover(new Blob())).resolves.toStrictEqual({ small: btoa('drawn'), large: btoa('drawn') });
        expect(drawImage.mock.calls.map(([, ...place]) => place)).toStrictEqual([
            [50, 0, 200, 200, 0, 0, 96, 96],
            // It is not made bigger than it is
            [50, 0, 200, 200, 0, 0, 200, 200],
        ]);
        expect(toBlob.mock.calls.map(([, ...how]) => how)).toStrictEqual([
            ['image/webp', 0.75],
            ['image/webp', 0.75],
        ]);
        expect(close).toHaveBeenCalledOnce();
    });

    it('should be a JPEG where there is no WebP', async () => {
        toBlob.mockImplementation((done, type) =>
            done(type === 'image/webp' ? new Blob(['png'], { type: 'image/png' }) : new Blob([type!], { type })),
        );

        await expect(shrinkCover(new Blob())).resolves.toStrictEqual({ small: btoa('image/jpeg'), large: btoa('image/jpeg') });
    });

    it('should fail when it can not be drawn', async () => {
        toBlob.mockImplementation((done) => done(null));

        await expect(shrinkCover(new Blob())).rejects.toThrow('It can not be drawn');
        expect(close).toHaveBeenCalledOnce();
    });
});
