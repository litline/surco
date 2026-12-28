import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import { readNames, splitDisc } from './file-names.function';
import { findWarnings } from './find-warnings.function';
import { readCover, readFacts, toFacts } from './read-facts.function';
import { ISongFacts, NO_FACTS } from './song-facts.interface';
import { splitArtists, splitTitle } from './split-artists.function';
import { IReadSong, pickCover, toAlbums } from './to-albums.function';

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

    it('should find the cover', () => {
        const image = (name: string, path = 'A/B') => ({ name, path });

        expect(pickCover([image('back.jpg'), image('Cover.jpg')], ['A/B'])).toMatchObject({ name: 'Cover.jpg' });
        expect(pickCover([image('scan.jpg')], ['A/B'])).toMatchObject({ name: 'scan.jpg' });
        expect(pickCover([image('1.jpg'), image('2.jpg')], ['A/B'])).toBeUndefined();
        expect(pickCover([image('cover.jpg', 'C')], ['A/B'])).toBeUndefined();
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
});
