import { IAlbumDraft, ISongDraft } from './album-draft.interface';
import {
    applyCleaning,
    confirmedAliases,
    countCleaned,
    countRules,
    findAliases,
    NO_CLEANING,
    toggleAlias,
    wasBefore,
} from './apply-cleaning.function';
import { cleanSongs, findDoubts, splitTitleByDash, toReplacer } from './clean-songs.function';
import { CLEAN_RULES, ICleaning, SAFE_RULES } from './cleaning.interface';
import { toReader } from './read-pattern.function';
import { stripAds, toName } from './strip-ads.function';
import { isNear } from './is-near.function';
import { titleOfFile } from './title-of-file.function';
import { toAlbums } from './to-albums.function';

interface ISaid {
    title: string;
    file?: string;
    artists?: string[];
    track?: number;
}

/** With the names of the files there is nothing left to clean in the titles */
const TITLE_RULES = CLEAN_RULES.filter((rule) => rule !== 'files');
const CATALOG = ['Kase.O', 'Sho-Hai', 'SFDK', 'Zatu'];
const clean = (songs: (ISaid | string)[], cleaning: Partial<ICleaning> = {}, album = { artist: 'Triana', title: 'El patio' }) =>
    cleanSongs(
        {
            ...album,
            songs: songs
                .map((song) => (typeof song === 'string' ? { title: song } : song))
                .map(({ title, file, artists, track }, index) => ({
                    ...{ title, fileName: `${file ?? title}.mp3`, artists: artists ?? [album.artist] },
                    ...{ disc: 1, track: track ?? index + 1 },
                })),
        },
        { ...NO_CLEANING, rules: TITLE_RULES, ...cleaning },
        CATALOG,
    ).map(({ text }) => text);
const titles = (...args: Parameters<typeof clean>) => clean(...args).map(({ title }) => title);

describe('cleanSongs', () => {
    it('should take out the number of the song', () => {
        expect(titles(['01. Caramelo', '02-Solido', '3- Mira', '04 - 04 - Original'])).toStrictEqual([
            ...['Caramelo', 'Solido', 'Mira', 'Original'],
        ]);
        // The number is of another list, but every song has it
        expect(titles(['11 Uno', '12 Dos', '13. Tres'].map((title) => ({ title, track: undefined })))).toStrictEqual([
            ...['11 Uno', '12 Dos', 'Tres'],
        ]);
    });

    it('should leave the numbers that are in the title', () => {
        const names = ['Intro', '400 golpes', '13 balas', '2.0.0.8', '6.000 motivos', '7', '1989'];

        expect(titles(names)).toStrictEqual(names);
        expect(titles(['01. Uno', '02. Dos', '03. Tres', '13 balas'])).toContain('13 balas');
        expect(titles(['01. Uno', '02. 13 balas', '03. Tres'])).toContain('13 balas');
    });

    it('should take out who plays, in front or behind', () => {
        expect(titles(['Triana - Recuerdos', 'Los 400 golpes - TRIANA', 'Triana - 03 - Sé de un lugar'])).toStrictEqual([
            ...['Recuerdos', 'Los 400 golpes', 'Sé de un lugar'],
        ]);
        expect(titles(['Mi novia - Nega'], {}, { artist: 'El Nega', title: 'X' })).toStrictEqual(['Mi novia']);
    });

    it('should see who plays each song of a record of many', () => {
        const mixtape = { artist: 'Kiki Sound', title: 'Semillas' };

        expect(
            clean(
                ['Green Valley - Semillas', 'Zarman - En la ciudad', 'Kase O - Libertad', 'Capaz - Mejor vete - Semillas'],
                {},
                mixtape,
            ),
        ).toMatchObject([
            { title: 'Semillas', artists: ['Green Valley'] },
            { title: 'En la ciudad', artists: ['Zarman'] },
            { title: 'Libertad', artists: ['Kase.O'] },
            { title: 'Mejor vete', artists: ['Capaz'] },
        ]);
        expect(clean(['Tosko "Sonar"', 'Morodo "Oye"', 'Lasai "Mira"', 'Otra'], {}, mixtape)).toMatchObject([
            { title: 'Sonar', artists: ['Tosko'] },
            { title: 'Oye', artists: ['Morodo'] },
            { title: 'Mira', artists: ['Lasai'] },
            { title: 'Otra', artists: ['Kiki Sound'] },
        ]);
        // Behind, when that is who is known, or when it is the same in all of them
        expect(clean(['Muere - Kase O', 'Latidos - Zatu', 'Vino - Hate'], {}, mixtape)).toMatchObject([
            ...[{ artists: ['Kase.O'] }, { artists: ['Zatu'] }, { title: 'Vino', artists: ['Hate'] }],
        ]);
        expect(clean(['Uno - Smash', 'Dos - Smash', 'Tres - Smash'], {}, mixtape)[0]).toMatchObject({
            ...{ title: 'Uno', artists: ['Smash'] },
        });
        expect(titles(['Uno - Semillas', 'Dos - Semillas', 'Tres - Semillas'], {}, mixtape)).toStrictEqual([
            ...['Uno', 'Dos', 'Tres'],
        ]);
    });

    it('should leave the dashes that say nothing clear', () => {
        const names = ['Sevilla - Parte 2', 'Fruta - Energy Remix', 'Rap (con Iam - Franki)', 'Calor - Frío', 'Otra', 'Más'];

        expect(titles(names, { rules: SAFE_RULES })).toStrictEqual(names);
        expect(findDoubts([...names, '13- Algo', '400 golpes'])).toStrictEqual(['Calor - Frío', '13- Algo']);
        expect(splitTitleByDash('Uno (a - b) – Dos')).toStrictEqual(['Uno (a - b)', 'Dos']);
        // One alone, of somebody that is known or of nobody
        expect(clean(['Zatu - Latidos', 'Uno', 'Dos'])[0]).toMatchObject({ title: 'Latidos', artists: ['Zatu'] });
        expect(clean([{ title: 'Duki - Goteo', artists: [] }], {}, { artist: '', title: '' })).toMatchObject([
            { title: 'Goteo', artists: ['Duki'] },
        ]);
    });

    it('should look for what is missing in the name of the file', () => {
        expect(
            clean([
                { title: 'Track14', file: '01. Drunken monkey', track: 14 },
                { title: 'Track2', file: 'Track 2' },
                { title: 'el hijo adoptado de jacques me', file: '03. Triana - El hijo adoptado de Jacques Mesrine - www.a.com' },
                { title: '08-Orejas al Lobo [One Love] uno', file: '08-Orejas al Lobo [One Love] uno 1' },
                { title: 'Los_peliculistas' },
            ]),
        ).toMatchObject([
            { title: 'Drunken monkey', track: 1 },
            { title: 'Track2' },
            { title: 'El hijo adoptado de Jacques Mesrine' },
            { title: '08-Orejas al Lobo [One Love] uno' },
            { title: 'Los peliculistas' },
        ]);
    });

    it('should give the guests and who made it their place', () => {
        const [one, two, three, four, five, six] = clean([
            { title: 'Rapzilla (Con Capaz, Sho Hai y Zatu) (Prod.DJ Keru)' },
            { title: 'Él (con Shotta, remix)' },
            { title: 'Despertad (con Jeanette)', artists: ['Día Sexto/Jeanette'] },
            { title: 'Escribe ft Morodo' },
            { title: 'Hecho (con amor)' },
            { title: '(con Zatu)' },
        ]);

        expect(one).toMatchObject({
            ...{ title: 'Rapzilla', artists: ['Triana', 'Capaz', 'Sho-Hai', 'Zatu'], credit: 'Rapzilla: Prod. DJ Keru' },
        });
        expect(two).toMatchObject({ title: 'Él (remix)', artists: ['Triana', 'Shotta'] });
        expect(three).toMatchObject({ title: 'Despertad', artists: ['Día Sexto', 'Jeanette'] });
        expect(four).toMatchObject({ title: 'Escribe', artists: ['Triana', 'Morodo'] });
        expect(five).toMatchObject({ title: 'Hecho (con amor)', artists: ['Triana'] });
        expect(six).toMatchObject({ title: '(con Zatu)', artists: ['Triana'] });
    });

    it('should calm down who shouts, with the names as they are', () => {
        expect(titles(['LAS PIEDRAS DEL CAMINO', 'MUERE CON KASE.O', 'INTERLUDIO II', '¿QUÉ ES S.O.S.?'])).toStrictEqual([
            ...['Las piedras del camino', 'Muere con Kase.O', 'Interludio II', '¿Qué es S.O.S.?'],
        ]);
        expect(titles(['SFDK', 'nacido en el asfalto', 'Los Míos', '...ella'])).toStrictEqual([
            ...['SFDK', 'Nacido en el asfalto', 'Los Míos', '...Ella'],
        ]);
        expect(clean([{ title: 'Uno', artists: ['SHO HAI'] }])[0].artists).toStrictEqual(['Sho-Hai']);
    });

    it('should replace, also with expressions, without leaving a song without title', () => {
        const replace = (find: string, by: string, regex = false) =>
            titles(['Libertad (dubplate)', 'Dubplate'], { rules: [], replacements: [{ find, by, regex }] });

        expect(replace('dubplate', '')).toStrictEqual(['Libertad', 'Dubplate']);
        expect(replace('(', '$&')).toStrictEqual(['Libertad $&dubplate)', 'Dubplate']);
        expect(replace('^(\\w+) .*$', '$1!', true)).toStrictEqual(['Libertad!', 'Dubplate']);
        expect(replace('(', '', true)).toStrictEqual(['Libertad (dubplate)', 'Dubplate']);
        expect(toReplacer({ find: '', by: '', regex: false })).toBeUndefined();
    });
});

describe('toReader', () => {
    const read = (text: string, from: string) => toReader({ text, from: 'title' })?.(from);

    it('should read each field where the pattern says', () => {
        expect(read('%pista%. %artista% - %título%', '03. Triana - Sé de un lugar - En vivo')).toStrictEqual({
            ...{ track: 3, artists: ['Triana'], title: 'Sé de un lugar - En vivo' },
        });
        expect(read('%disc%-%track% %title% (%year%) [%nothing%]', '1-02 Uno (1975) [web]')).toStrictEqual({
            ...{ disc: 1, track: 2, title: 'Uno', year: 1975 },
        });
        expect(read('%año% %title%', '1975 Uno')).toStrictEqual({ year: 1975, title: 'Uno' });
    });

    it('should leave what is not like that', () => {
        expect(read('%artista% - %título%', 'Uno')).toBeUndefined();
        expect(read('título', 'título')).toBeUndefined();
        expect(read('%otra%', 'Uno')).toBeUndefined();
    });

    it('should read from the name of the file', () => {
        expect(
            clean([{ title: 'x', file: 'Lole_-_Todo es de color' }], {
                ...{ rules: [], pattern: { text: '%artist% - %title%', from: 'file' } },
            }),
        ).toMatchObject([{ title: 'Todo es de color', artists: ['Lole'], track: 1 }]);
    });
});

describe('stripAds', () => {
    it.each([
        ['Lherida - www.hhgroups.com', 'Lherida'],
        ['Lherida [http://a.b/c]', 'Lherida'],
        ['Uno (Official Music Video) [HD]', 'Uno'],
        ['Uno (Videoclip Oficial)', 'Uno'],
        ['Uno - Official Video', 'Uno'],
        ['Uno (Oddities) [Royalty Free Music]', 'Uno (Oddities)'],
        ['Uno [No Copyright Music]', 'Uno'],
        ['Myspiz.com', 'Myspiz.com'],
        ['Dignidad y cintas de vídeo', 'Dignidad y cintas de vídeo'],
        ['Uno (Audio de mi madre)', 'Uno (Audio de mi madre)'],
        ['www.hhgroups.com', 'www.hhgroups.com'],
    ])('should leave %s as %s', (title, left) => {
        expect(stripAds(title)).toBe(left);
    });

    it('should take the names of the files when the songs say nothing of use', () => {
        const same = ['01. No me calientes', '02 Jesucristo García', '10 Golfa'].map((file) => ({ file, title: 'Grandes.Exitos' }));

        // The same title in all of them is no title
        expect(clean(same, { rules: SAFE_RULES })).toMatchObject([
            ...[{ title: 'No me calientes', track: 1 }, { title: 'Jesucristo García', track: 2 }, { title: '10 Golfa' }],
        ]);

        const live = [
            { title: '1-sol', file: '01 - Sol de invierno' },
            { title: '2-corazon', file: '02 - Tu corazón (con Zatu)' },
            { title: 'Mi príncipes ni', file: '03 Ni príncipes ni princesas' },
            { title: 'Bribriblibli (En el rincón)', file: '04 - Bribriblibli' },
            { title: '400 golpes', file: '400 golpes' },
        ];

        expect(titles(live, { rules: ['number', 'longer'] })).toStrictEqual([
            ...['Sol de invierno', 'Tu corazón (con Zatu)', 'Mi príncipes ni', 'Bribriblibli (En el rincón)', '400 golpes'],
        ]);
        expect(titles(live, { rules: ['files'] })).toStrictEqual([
            ...['Sol de invierno', 'Tu corazón (con Zatu)', 'Ni príncipes ni princesas', 'Bribriblibli', '400 golpes'],
        ]);
    });

    it('should not believe the names that say nothing', () => {
        expect(['Rapsoda - www.a.b.net', 'Not Recognized', 'Desconocido', '[ http://a.net ]', ' ', undefined].map(toName)).toStrictEqual([
            ...['Rapsoda', undefined, undefined, undefined, undefined, undefined],
        ]);
    });
});

describe('applyCleaning', () => {
    const song = (key: string, title: string, track: number): ISongDraft => ({
        ...{ key, title, track, fileName: `${key}.mp3`, artists: ['Triana'], disc: 1, genres: [], moods: [], tags: [] },
    });
    const ALBUM: IAlbumDraft = {
        ...{ title: 'El patio', artist: 'sho hai', type: 'album', released: '', license: '', credits: 'Portada: Ana' },
        songs: [song('a', '01. Uno (con Zatu) [prod. Lole]', 1), song('b', '02. Dos', 2)],
    };
    const apply = (album: IAlbumDraft, changes: Partial<ICleaning>) =>
        applyCleaning(album, { ...NO_CLEANING, ...changes }, CATALOG);

    it('should clean, and leave everything as it was', () => {
        const all = apply(ALBUM, { rules: TITLE_RULES });

        expect(all).toMatchObject({
            ...{ artist: 'Sho-Hai', credits: 'Portada: Ana\nUno: prod. Lole' },
            songs: [{ title: 'Uno', artists: ['Triana', 'Zatu'] }, { title: 'Dos' }],
        });
        expect(countCleaned(all)).toBe(2);
        expect(wasBefore(all.songs[0])).toStrictEqual({ title: '01. Uno (con Zatu) [prod. Lole]', artists: 'Triana' });
        expect(wasBefore(ALBUM.songs[0])).toStrictEqual({ title: undefined, artists: undefined });

        const back = apply(all, {});

        expect(back).toMatchObject(ALBUM);
        expect(countCleaned(back)).toBe(0);
    });

    it('should not touch what is written by hand', () => {
        const cleaned = apply(ALBUM, { rules: ['number'] });
        const written = {
            ...{ ...cleaned, artist: 'Otro', credits: `${cleaned.credits}\nMezcla: Eva` },
            songs: cleaned.songs.map((one) => (one.key === 'b' ? { ...one, title: 'Dos y medio' } : one)),
        };

        expect(apply(written, { rules: TITLE_RULES })).toMatchObject({
            ...{ artist: 'Otro', credits: 'Portada: Ana\nMezcla: Eva\nUno: prod. Lole' },
            songs: [{ title: 'Uno' }, { title: 'Dos y medio' }],
        });
        expect(apply(written, {}).songs.map(({ title }) => title)).toStrictEqual([ALBUM.songs[0].title, 'Dos y medio']);
    });

    it('should count what each rule would do, also when it is off', () => {
        const counts = countRules(ALBUM, CATALOG);

        expect([counts.get('number'), counts.get('guests'), counts.get('credits'), counts.get('ads')]).toStrictEqual([2, 1, 1, 0]);
    });
});

describe('toAlbums, cleaning', () => {
    const read = (name: string, path: string, facts = {}) => ({
        ...{ key: `${path}/${name}`, name, path },
        facts: { artists: [], genres: [], compilation: false, ...facts },
    });

    it('should propose it clean, and remember how it was', () => {
        const [album] = toAlbums(
            ['Zarman - Uno', 'KASE O - Dos', 'Lasai - Tres'].map((title, index) =>
                read(`${index}.mp3`, 'M/Semillas', { title: `0${index + 1}. ${title}`, track: index + 1, artists: ['Kiki'], album: 'Semillas' }),
            ),
            CATALOG,
        );

        expect(album).toMatchObject({
            ...{ title: 'Semillas', artist: 'Kiki', cleaning: { rules: SAFE_RULES } },
            songs: [{ title: 'Uno' }, { title: 'Dos', artists: ['Kase.O'], raw: { title: '02. KASE O - Dos' } }, { title: 'Tres' }],
        });
    });

    it('should know who a loose song is of', () => {
        expect(toAlbums([read('Duki - Goteo.mp3', '')])).toMatchObject([
            { title: 'Goteo', artist: 'Duki', songs: [{ title: 'Goteo', artists: ['Duki'] }] },
        ]);
        expect(toAlbums([read('A - Uno.mp3', 'Mix/X'), read('B - Dos.mp3', 'Mix/X'), read('C - Tres.mp3', 'Mix/X')])[0].songs).toHaveLength(3);
    });

    it('should tell the number of a song from the one of its title', () => {
        const [rare] = toAlbums(['4 minutos.mp3', 'Laura.mp3', 'Otra.mp3'].map((name) => read(name, 'Rarezas')));
        const [normal] = toAlbums(['1 Uno.mp3', '2 Dos.mp3'].map((name) => read(name, 'Normal')));

        expect(rare.songs.map(({ title, track }) => [title, track])).toContainEqual(['4 minutos', undefined]);
        expect(normal.songs.map(({ title, track }) => [title, track])).toStrictEqual([['Uno', 1], ['Dos', 2]]);
    });
});

describe('who is who', () => {
    const ONLY = { rules: ['aliases'] as ICleaning['rules'] };
    const of = (artists: string[], cleaning: Partial<ICleaning> = ONLY) => clean([{ title: 'Una', artists }], cleaning)[0];

    it('should take the second name out of an artist, and say it', () => {
        expect(of(['Kami aka Kiki Sound'])).toMatchObject({
            artists: ['Kami'],
            aliases: [{ artist: 'Kami', other: 'Kiki Sound' }],
        });
        expect(of(['Bls (a.k.a. Rigor Mortis)', 'Kase O AKA Javato [32. Raíces]'])).toMatchObject({
            artists: ['Bls', 'Kase.O'],
            aliases: [
                { artist: 'Bls', other: 'Rigor Mortis' },
                { artist: 'Kase.O', other: 'Javato' },
            ],
        });
        // They are the same one for the catalogue
        expect(of(['Kase O aka Kase.O'])).toMatchObject({ artists: ['Kase.O'] });
        expect(of(['Kase O aka Kase.O'])).not.toHaveProperty('aliases');

        for (const name of ['Osaka', 'AKA', 'Aka Moon', 'Tanaka Trio']) {
            expect(of([name])).toMatchObject({ artists: [name] });
        }
    });

    it('should split two artists when one of them is known, and they are not somebody together', () => {
        const split = (name: string) => of([name], { rules: ['split'] }).artists;

        expect(split('Kase O & Kamikaze')).toStrictEqual(['Kase.O', 'Kamikaze']);
        expect(split('Zatu, Acción Sánchez y Shotta')).toStrictEqual(['Zatu', 'Acción Sánchez', 'Shotta']);
        expect(split('Natos y Waor')).toStrictEqual(['Natos y Waor']);
        expect(
            cleanSongs(
                { artist: '', title: '', songs: [{ title: 'Una', artists: ['Zatu y Shotta'], disc: 1, fileName: 'una.mp3' }] },
                { ...NO_CLEANING, rules: ['split'] },
                ['Zatu', 'Zatu y Shotta'],
            )[0].text.artists,
        ).toStrictEqual(['Zatu y Shotta']);
    });

    it('should ask the file who plays when the song does not say it', () => {
        const ask = (title: string, file: string, artists: string[] = []) =>
            clean([{ title, file, artists }], { rules: ['artist', 'aliases'] })[0].artists;

        expect(ask('Fiesta', 'Fiesta (con Kase.O) - Kami aka Kiki Sound [32. Raíces]')).toStrictEqual(['Kami']);
        expect(ask('La Verdad', '30 - Frank T - La Verdad (con Zenit)')).toStrictEqual(['Frank T']);
        expect(ask('Puedo', 'Otra cosa - El Chojin')).toStrictEqual([]);
        expect(ask('Puedo', 'Puedo - remix')).toStrictEqual([]);
        expect(ask('Puedo', 'Puedo - El Chojin', ['Frank T'])).toStrictEqual(['Frank T']);
    });

    it('should know the other names of the artists of the catalogue', () => {
        const other = [{ name: 'Kami', artist: 'Kamikaze' }];
        const album: IAlbumDraft = {
            ...{ title: 'Una', artist: 'Kami', type: 'single', released: '', license: '', credits: '' },
            songs: [{ key: 'a', fileName: 'a.mp3', title: 'Una', artists: ['Kami'], disc: 1, genres: [], moods: [], tags: [] }],
        };
        const named = applyCleaning(album, { ...NO_CLEANING, rules: ['names'] }, other);

        expect(named).toMatchObject({ artist: 'Kamikaze', songs: [{ artists: ['Kamikaze'] }] });
        expect(applyCleaning(named, NO_CLEANING, other)).toMatchObject({ artist: 'Kami', songs: [{ artists: ['Kami'] }] });
    });

    it('should clean whose is the record as its songs', () => {
        const [album] = toAlbums([
            {
                ...{ key: 'a', name: '01.mp3', path: 'Prueba' },
                facts: {
                    ...{ title: 'Balas', artists: ['Bls aka Rigor Mortis'], albumArtist: 'Bls aka Rigor Mortis' },
                    ...{ album: 'Prueba', genres: [], compilation: false },
                },
            },
        ]);

        expect(album).toMatchObject({ artist: 'Bls', songs: [{ artists: ['Bls'] }] });
        expect(findAliases(album)).toStrictEqual([{ artist: 'Bls', other: 'Rigor Mortis' }]);
        expect(applyCleaning(album, NO_CLEANING, []).artist).toBe('Bls aka Rigor Mortis');
        // What somebody writes stays
        expect(applyCleaning({ ...album, artist: 'Otro' }, NO_CLEANING, []).artist).toBe('Otro');
    });

    it('should only keep what somebody confirms', () => {
        const song = (key: string, artists: string[]): ISongDraft => ({
            ...{ key, fileName: `${key}.mp3`, title: key, artists, disc: 1, genres: [], moods: [], tags: [] },
        });
        const album = applyCleaning(
            {
                ...{ title: 'X', artist: 'Kami', type: 'single', released: '', license: '', credits: '' },
                songs: [song('a', ['Kami aka Kiki Sound']), song('b', ['Kami aka Kiki Sound']), song('c', ['Yin aka Tiger'])],
            },
            { ...NO_CLEANING, ...ONLY },
            [],
        );
        const [kami, yin] = findAliases(album);

        expect([kami, yin]).toStrictEqual([
            { artist: 'Kami', other: 'Kiki Sound' },
            { artist: 'Yin', other: 'Tiger' },
        ]);
        expect(confirmedAliases(album)).toStrictEqual([]);
        const chosen = { ...album, aliases: toggleAlias(album, kami) };
        expect(confirmedAliases(chosen)).toStrictEqual([kami]);
        expect(toggleAlias(chosen, kami)).toStrictEqual([]);
        // It does not play there anymore, or it was cleaned another way
        expect(confirmedAliases({ ...chosen, songs: [song('a', ['Otro'])] })).toStrictEqual([]);
        expect(confirmedAliases(applyCleaning(chosen, NO_CLEANING, []))).toStrictEqual([]);
    });

    it('should not give a folder of many to the first one that is known', () => {
        const facts = { artists: [], genres: [], album: 'Youtube', compilation: false };
        const read = ['Uno - A', 'Dos - B', 'nadie'].map((name) => ({
            ...{ key: name, name: `${name}.mp3`, path: 'Youtube' },
            facts: { ...facts, title: name.split(' - ').at(-1)! },
        }));

        expect(toAlbums(read)[0].artist).toBe('Varios artistas');
        expect(toAlbums(read.slice(0, 1))[0]).toMatchObject({ artist: 'Uno', songs: [{ title: 'A', artists: ['Uno'] }] });
    });
});

describe('titleOfFile', () => {
    it.each([
        ['Triana - El patio - 04 - Sé de un lugar', { title: 'Sé de un lugar', track: 4 }],
        ['papel secante-www.mp3-es.com', { title: 'papel secante' }],
        ['2.0.0.8', { title: '2.0.0.8' }],
        ['12 Marea', { title: 'Marea', track: 12 }],
        ['07', undefined],
        ['Track 07', undefined],
        // The song that gives its name to the record
        ['El patio', { title: 'El patio' }],
        ['Smash - El patio', { title: 'Smash - El patio' }],
    ])('should read %s', (file, title) => {
        expect(titleOfFile(file, { artist: 'Triana', title: 'El patio', track: 12 })).toStrictEqual(title);
    });
});

describe('isNear', () => {
    it.each([
        ['Extremeduro', 'Extremoduro', true],
        ['Extremo Duro', 'Extremoduro', true],
        ['Los Suaves de Orense', 'Los Suabes d Orense', true],
        ['Mala', 'Maná', false],
        ['Triana', 'Lole', false],
        ['', '', false],
    ])('should compare %s and %s', (one, other, near) => {
        expect(isNear(one, other)).toBe(near);
    });
});
