import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import { readNames, splitDisc } from './file-names.function';
import { findWarnings } from './find-warnings.function';
import { readCover, readFacts, toFacts } from './read-facts.function';
import { ISongFacts, NO_FACTS } from './song-facts.interface';
import { splitArtists, splitTitle } from './split-artists.function';
import { findPieces, joinAlbums } from './find-pieces.function';
import { findNewArtists, findTwins, twinsOf } from './find-twins.function';
import { IImage, imagesOf, repeatedPrints, sortCovers } from './pick-cover.function';
import { IReadSong, toAlbums } from './to-albums.function';

describe('splitArtists', () => {
    it.each([
        [['Triana feat. Lole'], ['Triana', 'Lole']],
        [['Triana ft Lole; Manuel'], ['Triana', 'Lole', 'Manuel']],
        [['Triana (feat. Lole)'], ['Triana', 'Lole']],
        [['Simon & Garfunkel'], ['Simon & Garfunkel']],
        [['Earth, Wind & Fire'], ['Earth, Wind & Fire']],
        [['Rosalía', 'ROSALIA', ''], ['Rosalía']],
    ])('should find in %j %j', (names, artists) => {
        expect(splitArtists(names)).toStrictEqual(artists);
    });

    it('should take the guests out of the title', () => {
        expect(splitTitle('Abre la puerta (feat. Lole)')).toStrictEqual({ title: 'Abre la puerta', guests: ['Lole'] });
        expect(splitTitle('Feat (Live)')).toStrictEqual({ title: 'Feat (Live)', guests: [] });
    });
});

describe('readNames', () => {
    it.each([
        [
            '03 - Recuerdos de una noche.flac',
            'Música/Triana/El patio/CD2',
            { title: 'Recuerdos de una noche', track: 3, disc: 2, album: 'El patio', artist: 'Triana', folder: 'Música/Triana/El patio' },
        ],
        ['1-03 Todo.mp3', 'Triana - 1975 - El patio [FLAC]', { title: 'Todo', disc: 1, track: 3, album: 'El patio', artist: 'Triana', released: '1975' }],
        ['Triana - 04 - Sé de un lugar.mp3', 'Triana/(1975) El patio', { title: 'Sé de un lugar', track: 4, album: 'El patio', released: '1975' }],
        ['Una_noche_de_amor.mp3', 'Música/El patio (1975)', { title: 'Una noche de amor', track: undefined, album: 'El patio', artist: undefined }],
        ['07.mp3', '', { title: '07', track: undefined, album: undefined, artist: undefined }],
        ['Suelta.mp3', 'Descargas', { title: 'Suelta', album: undefined, artist: undefined }],
        ['01 Uno.mp3', 'Taylor/1989', { title: 'Uno', artist: 'Taylor', album: '1989' }],
    ])('should read %s in %s', (name, path, names) => {
        expect(readNames(name, path)).toMatchObject(names);
    });

    it('should take the disc out of the title of a record', () => {
        expect(splitDisc('El patio (CD 2)')).toStrictEqual({ album: 'El patio', disc: 2 });
        expect(splitDisc('El patio - Disc 1')).toStrictEqual({ album: 'El patio', disc: 1 });
        expect(splitDisc('Disco 2')).toStrictEqual({ album: 'Disco 2' });
        expect(splitDisc('Discovery')).toStrictEqual({ album: 'Discovery' });
    });
});

describe('toFacts', () => {
    it('should understand what the library reads', () => {
        const common = {
            title: 'Abre la puerta (feat. Lole)',
            artist: 'Triana',
            albumArtist: ' ',
            album: 'El patio',
            date: '2003-00-00',
            originalDate: '1975-04-14',
            genres: ['Rock andaluz; Rock/Pop', 'rock'],
            trackNumber: 1,
            license: 'CC BY',
        };

        expect(toFacts({ common, format: { duration: 588.2 } } as never)).toStrictEqual({
            title: 'Abre la puerta',
            artists: ['Triana', 'Lole'],
            albumArtist: undefined,
            album: 'El patio',
            released: '2003',
            year: 1975,
            genres: ['Rock andaluz', 'Rock', 'Pop'],
            disc: undefined,
            track: 1,
            duration: 588.2,
            license: 'CC BY',
            compilation: false,
        });
        expect(
            toFacts({ common: { ...common, artists: ['A', 'B'], date: '1975-04-14' }, format: {} } as never),
        ).toMatchObject({ artists: ['A', 'B', 'Lole'], released: '1975-04-14' });
    });

    it.each([
        [{ codec: 'MPEG 1 Layer 3', bitrate: 127_998, sampleRate: 22_050 }, { format: 'MP3', lossless: false, kbps: 128, khz: 22.1 }],
        [{ codec: 'FLAC', lossless: true, sampleRate: 44_100 }, { format: 'FLAC', lossless: true, khz: 44.1 }],
        [{ container: 'Rare' }, { format: 'Rare', lossless: false }],
        [{}, undefined],
    ])('should say how %j sounds', (format, quality) => {
        expect(toFacts({ common: {}, format } as never).quality).toStrictEqual(quality);
    });

    it('should read a real file', async () => {
        const text = (value: string) => new TextEncoder().encode(value);
        const frame = (id: string, body: Uint8Array) => [...text(id), 0, 0, 0, body.length, 0, 0, ...body];
        const picture = [0, ...text('image/png'), 0, 3, 0, 1, 2, 3];
        const tag = [
            ...frame('TIT2', Uint8Array.of(3, ...text('Uno'))),
            ...frame('TPE1', Uint8Array.of(3, ...text('Triana'))),
            ...frame('APIC', Uint8Array.from(picture)),
        ];
        const samples = Array.from({ length: 40 }, () => [0xff, 0xfb, 0x90, 0x00, ...new Array(413).fill(0)]).flat();
        const file = new Blob([Uint8Array.from([...text('ID3'), 3, 0, 0, 0, 0, tag.length >> 7, tag.length & 127, ...tag, ...samples])]);

        await expect(readFacts(file)).resolves.toMatchObject({ title: 'Uno', artists: ['Triana'], duration: expect.closeTo(1.04, 1) });
        await expect((await readCover(file))!.arrayBuffer()).resolves.toHaveProperty('byteLength', 3);
        await expect(readCover(new Blob([Uint8Array.from(samples)]))).resolves.toBeUndefined();
    });
});

describe('toAlbums', () => {
    let count = 0;
    const read = (name: string, path: string, facts: Partial<ISongFacts> = {}): IReadSong => ({
        key: `${count++}`,
        name,
        path,
        facts: { ...NO_FACTS, ...facts },
    });

    it('should put each song in its record, in order', () => {
        const patio = { album: 'El patio', artists: ['Triana'], released: '1975', duration: 400 };
        const albums = toAlbums([
            read('b.flac', 'M/P', { ...patio, title: 'Dos', track: 2 }),
            read('a.flac', 'M/P', { ...patio, title: 'Uno', track: 1, albumArtist: 'TRIANA' }),
            read('c.flac', 'M/H', { album: 'Hijos del agobio', albumArtist: 'Triana', artists: ['Triana', 'Lole'] }),
        ]);

        expect(albums).toMatchObject([
            { title: 'El patio', artist: 'TRIANA', type: 'single', released: '1975', songs: [{ title: 'Uno' }, { title: 'Dos' }] },
            { title: 'Hijos del agobio', artist: 'Triana', songs: [{ title: 'c', artists: ['Triana', 'Lole'] }] },
        ]);
    });

    it('should join the discs of a record, from its folders or its title', () => {
        const albums = toAlbums([
            read('01 A.mp3', 'Queen/Live/CD2'),
            read('01 B.mp3', 'Queen/Live/CD1'),
            read('x.mp3', 'Other', { album: 'Best (Disc 2)', artists: ['Queen'], track: 1 }),
            read('y.mp3', 'More', { album: 'Best (Disc 1)', artists: ['Queen'], track: 1 }),
        ]);

        expect(albums).toMatchObject([
            { title: 'Live', artist: 'Queen', songs: [{ title: 'B', disc: 1, artists: ['Queen'] }, { title: 'A', disc: 2 }] },
            { title: 'Best', artist: 'Queen', songs: [{ title: 'y' }, { title: 'x' }] },
        ]);
    });

    it('should know the ones of many', () => {
        const [together, said] = toAlbums([
            read('1.mp3', 'Verano', { artists: ['A'], album: 'Verano' }),
            read('2.mp3', 'Verano', { artists: ['B'], album: 'Verano' }),
            read('3.mp3', 'Otro', { artists: ['A'], album: 'Otro', albumArtist: 'Various Artists' }),
        ]);

        expect(together).toMatchObject({ artist: 'Varios artistas', type: 'compilation' });
        expect(said).toMatchObject({ artist: 'Varios artistas', type: 'compilation' });
    });

    it.each(['antiheroe', 'surco/antiheroe'])('should put with the rest the only song that says something, in %s', (path) => {
        const tagged = { title: 'Antihéroe', album: 'Antihéroe', artists: ['Jarfaiter'], albumArtist: 'Jarfaiter', track: 9 };

        expect(
            toAlbums([
                read('1 - intro.mp3', path),
                read('10. Libertad.mp3', path),
                read('8.Destornilladores.mp3', path),
                read('9. Antihéroe.mp3', path, { ...tagged, released: '2015' }),
            ]),
        ).toMatchObject([
            {
                ...{ title: 'Antihéroe', artist: 'Jarfaiter', released: '2015' },
                songs: [
                    { title: 'intro', track: 1, artists: ['Jarfaiter'] },
                    { title: 'Destornilladores', track: 8 },
                    { title: 'Antihéroe', track: 9 },
                    { title: 'Libertad', track: 10 },
                ],
            },
        ]);
    });

    it('should leave apart the songs that say nothing when they could be of two records', () => {
        const one = (artist: string) => read(`${artist}.mp3`, 'Directo', { album: 'Directo', albumArtist: artist });

        expect(toAlbums([read('1. Uno.mp3', 'Directo'), one('A'), one('B')])).toHaveLength(3);
        expect(toAlbums([read('1. Uno.mp3', 'Otra/Directo'), one('A')])).toHaveLength(2);
    });

    it('should not mix two records with the same title', () => {
        expect(
            toAlbums([
                read('1.mp3', 'A/Grandes éxitos', { artists: ['A'], album: 'Grandes éxitos' }),
                read('1.mp3', 'B/Grandes éxitos', { artists: ['B'], album: 'Grandes éxitos' }),
            ]),
        ).toHaveLength(2);
    });

    it('should make a record with each song that says nothing', () => {
        expect(toAlbums([read('Suelta.mp3', ''), read('Otra.mp3', '')])).toMatchObject([
            { title: 'Suelta', artist: '', type: 'single' },
            { title: 'Otra' },
        ]);
    });

    it('should see what is an EP and what is a record', () => {
        const many = (length: number, duration: number) =>
            toAlbums(Array.from({ length }, (_, index) => read(`${index}.mp3`, 'A/B', { duration })))[0].type;

        expect([many(3, 200), many(5, 200), many(8, 200), many(2, 1200)]).toStrictEqual(['single', 'ep', 'album', 'album']);
    });

    it('should not believe the genres that say nothing', () => {
        const genres = ['Other', 'General Rock', 'Rock', 'Unknown', 'Misc'];

        expect(toAlbums([read('1.mp3', 'A/B', { genres })])[0].songs[0].genres).toStrictEqual(['Rock']);
    });

    it('should say when the folder and the songs do not agree', () => {
        const years = (path: string, facts: Partial<ISongFacts>) => toAlbums([read('1.mp3', path, { album: 'Agíla', ...facts })])[0].years;

        expect(years('1996 Agíla', { released: '2000-01-01', year: 2000 })).toStrictEqual({ folder: '1996', songs: '2000' });
        expect(years('1996 Agíla', { released: '1996', year: 1996 })).toBeUndefined();
        // Another edition of it
        expect(years('1996 Agíla', { released: '2011', year: 1996 })).toBeUndefined();
        expect(years('Agíla', { released: '2000', year: 2000 })).toBeUndefined();
    });
});

describe('covers', () => {
    const image = (name: string, side = 500, more: Partial<IImage> = {}): IImage => ({ name, path: 'A/B', width: side, height: side, ...more });
    const best = (images: IImage[], repeated?: Set<string>) => sortCovers(images, repeated).flatMap(({ sure, name }) => (sure ? name : []))[0];

    it('should find the front, wherever it says so', () => {
        expect(best([image('back.jpg', 900), image('Cover.jpg')])).toBe('Cover.jpg');
        expect(best([image('Trasera.jpg', 900), image('Triana_-_El_patio-front.jpg')])).toBe('Triana_-_El_patio-front.jpg');
        expect(best([image('El patio-cd.jpg', 900), image('El patio-inlay.jpg', 900)])).toBeUndefined();
        expect(best([image('scan.jpg')])).toBe('scan.jpg');
        expect(best([image('Back.jpg')])).toBeUndefined();
        expect(best([image('1.jpg'), image('2.jpg')])).toBeUndefined();
    });

    it('should offer the same drawing only once, with its best name', () => {
        const twice = ['scan.jpg', 'front.jpg'].map((name) => image(name, 500, { print: 'same' }));

        expect(sortCovers([...twice, image('back.jpg')]).map(({ name, sure }) => [name, sure])).toStrictEqual([
            ['front.jpg', true],
            ['back.jpg', false],
        ]);
        expect(best([image('1.jpg', 500, { print: 'same' }), image('2.jpg', 500, { print: 'same' })])).toBe('1.jpg');
    });

    it('should choose the biggest square, also the one that is inside of a song', () => {
        expect(best([image('Folder.jpg', 200), image('cover.png', 500)])).toBe('cover.png');
        expect(best([image('Folder.jpg', 200), image('inside', 953, { inside: true })])).toBe('inside');
        // Front and back together
        expect(best([image('front.jpg', 800, { width: 1700 }), image('cover.jpg', 500)])).toBe('cover.jpg');
        expect(best([image('cover.jpg', 1000), image('front.jpg', 3000)])).toBe('cover.jpg');
        expect(best([image('cover.jpg', 0), image('front.jpg', 10)])).toBe('front.jpg');
    });

    it('should not choose an icon', () => {
        const icon = image('Folder.jpg', 200, { print: 'aa' });
        const repeated = repeatedPrints([
            { folders: ['A/B'], images: [icon, { print: 'bb' }] },
            { folders: ['A/C'], images: [icon] },
            // The same record, that was split
            { folders: ['A/B'], images: [{ print: 'bb' }, {}] },
        ]);

        expect(repeated).toStrictEqual(new Set(['aa']));
        expect(best([icon], repeated)).toBeUndefined();
        expect(best([icon])).toBe('Folder.jpg');
        expect(best([image('Folder.jpg', 200, { print: 'fbfb56bb3494aaaa' })])).toBeUndefined();
    });

    it('should look inside of its folders, but not in the ones of others', () => {
        const paths = (folders: string[], others: string[][]) =>
            imagesOf([{ path: 'A' }, { path: 'A/B' }, { path: 'A/B/Letras' }, { path: 'C' }], folders, others).map(({ path }) => path);

        expect(paths(['A/B'], [['C']])).toStrictEqual(['A/B', 'A/B/Letras']);
        expect(paths(['A'], [['A/B']])).toStrictEqual(['A']);
        // Songs without a folder
        expect(paths([''], [['A/B']])).toStrictEqual(['A', 'C']);
    });
});

describe('a record in pieces', () => {
    const piece = (title: string, tracks: (number | undefined)[], more: Partial<IAlbumDraft> = {}, folder = 'A') => ({
        ...{ key: title, folders: [folder] },
        album: {
            ...{ title, artist: 'Triana', type: 'single', released: '', license: '', credits: '', ...more },
            songs: tracks.map((track) => ({ title: `${track}`, artists: ['Triana'], disc: 1, track, duration: 300 }) as ISongDraft),
        } as IAlbumDraft,
    });
    const titles = (...pieces: ReturnType<typeof piece>[]) => findPieces(pieces).map((group) => group.map(({ key }) => key));

    it('should be found when nothing is repeated', () => {
        expect(titles(piece('Patio (b)', [2]), piece('Patio', [1, 3]), piece('Patio (c)', [4], { artist: 'Triana y Lole' }))).toStrictEqual([
            ['Patio', 'Patio (b)', 'Patio (c)'],
        ]);
        expect(titles(piece('Patio', [1, 3]), piece('Otro', [1]))).toStrictEqual([]);
        expect(titles(piece('Patio', [1, 3]), piece('Otro', [undefined]))).toStrictEqual([]);
        expect(titles(piece('Patio', [1, 3]), piece('Otro', [2], {}, 'B'))).toStrictEqual([]);
        expect(titles(piece('Patio', [1, 3]), piece('Otro', [2], { artist: 'Smash' }))).toStrictEqual([]);
        expect(titles(piece('Patio', [1, 3], {}, ''), piece('Otro', [2], {}, ''))).toStrictEqual([]);
    });

    it('should be one again', () => {
        const [one, other] = [piece('Patio', [1, 3, 4, 5, 6]), piece('Otro', [2, 7], { released: '1975', credits: 'Voz: Ana' })];

        expect(joinAlbums([one.album, other.album])).toMatchObject({
            ...{ title: 'Patio', type: 'album', released: '1975', credits: 'Voz: Ana' },
            songs: [1, 2, 3, 4, 5, 6, 7].map((track) => ({ track })),
        });
    });

    it('should tell the artists that are nearly another one', () => {
        const albums = [piece('A', [1, 2], { artist: 'Trianna' }), piece('B', [1], { artist: 'Tria Na' }), piece('C', [1], { artist: 'Smash' })].map(
            ({ album }) => ({ ...album, songs: album.songs.map((song) => ({ ...song, artists: [album.artist] })) }),
        );

        expect(findNewArtists(albums, ['Smash'])).toStrictEqual(['Trianna', 'Tria Na']);
        expect(findTwins(albums, ['Smash'])).toStrictEqual([{ name: 'Tria Na', like: 'Trianna' }]);

        const twins = findTwins(albums, ['Smash', { name: 'Triana', artist: 'Triana de Sevilla' }]);

        expect(twins).toStrictEqual([
            { name: 'Trianna', like: 'Triana de Sevilla' },
            { name: 'Tria Na', like: 'Triana de Sevilla' },
        ]);
        expect(twinsOf(albums[1], twins)).toHaveLength(1);
        expect(twinsOf(albums[2], twins)).toHaveLength(0);
    });
});

describe('findWarnings', () => {
    const song = (title: string, track?: number, disc = 1): ISongDraft => ({
        ...{ key: title, fileName: title, title, artists: [], disc, track, genres: [], moods: [], tags: [], duration: 60 },
    });
    const codes = (songs: ISongDraft[]) => findWarnings({ songs } as IAlbumDraft).map(({ code, what }) => `${code}: ${what}`);

    it('should say nothing of a normal record', () => {
        expect(codes([song('A', 1), song('B', 2), song('C', 1, 2)])).toStrictEqual([]);
        expect(codes([song('A', 5)])).toStrictEqual([]);
        expect(codes([song('A')])).toStrictEqual([]);
    });

    it('should say what is strange', () => {
        expect(codes([song('A', 1), song('B', 4), song('C', 4), song('D'), song('a', 5)])).toStrictEqual([
            'noTrack: D',
            'repeatedTrack: 4',
            'gap: 2, 3',
            'repeatedSong: a',
        ]);
        expect(codes([song('A', 1), song('B', 1, 2), song('C', 3, 2)])).toStrictEqual(['gap: 2-2']);
    });

    it('should say what the files and the folder say', () => {
        const raw = (title: string, fileName: string, year = 2000, more: Partial<ISongDraft> = {}) => ({
            ...{ ...song(title, 1), fileName, year, raw: { title }, auto: { title } },
            ...more,
        });
        const album = {
            ...{ artist: 'Triana', title: 'El patio', years: { folder: '1996', songs: '2000' } },
            songs: [
                raw('sol', '01 - Sol de invierno.mp3', 1996),
                raw('Mi príncipes', '02 - Ni príncipes ni princesas.mp3', 2000, { disc: 2 }),
                raw('Tu corazón', '03 - Triana - Tu corazon.mp3', 2000, { disc: 3 }),
                // Written by hand
                raw('Otra', '04 - Una más.mp3', 2000, { disc: 4, raw: { title: 'una' }, auto: { title: 'una' } } as never),
            ],
        } as IAlbumDraft;

        expect(findWarnings(album)).toStrictEqual([
            { code: 'released', what: '1996, 2000' },
            { code: 'years', what: '2000 (3), 1996 (1)' },
            { code: 'names', what: 'sol → Sol de invierno, Mi príncipes → Ni príncipes ni princesas' },
        ]);
        expect(findWarnings({ ...album, type: 'compilation' }).map(({ code }) => code)).not.toContain('years');
    });

    it('should say what does not sound well', () => {
        const sounds = (kbps: number, khz: number, lossless = false) => ({ quality: { format: 'MP3', kbps, khz, lossless } });
        const bad = Array.from({ length: 6 }, (_, index) => ({ ...song(`${index}`, index + 1), ...sounds(96, 44.1) }));

        expect(findWarnings({ songs: [{ ...song('A', 1), ...sounds(128, 44.1) }, { ...song('B', 2), ...sounds(80, 48, true) }] })).toStrictEqual([]);
        expect(findWarnings({ songs: [{ ...song('A', 1), ...sounds(320, 22.1) }] })).toMatchObject([{ code: 'quality' }]);
        expect(findWarnings({ songs: bad })[0].what).toMatch(/^0 \(MP3 · 96 kbps · 44[.,]1 kHz\), .*, \+3$/);
    });
});
