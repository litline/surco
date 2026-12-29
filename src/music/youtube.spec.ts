import { readLink, readLinks } from './read-link.function';
import { nameSongs, readTracklist } from './read-tracklist.function';
import { IVideo, readList, readRecordName, readVideo } from './read-video.function';

const LIST = 'PLabcdefghijk';
const ID = 'dQw4w9WgXcQ';
const VIDEO = { kind: 'video', url: `https://www.youtube.com/watch?v=${ID}` };
const getVideo = (changes: Partial<IVideo> = {}): IVideo => ({ id: ID, title: 'Abre la puerta', channel: 'Triana', ...changes });

describe('Links of YouTube', () => {
    it('should know what each one is', () => {
        for (const link of [
            ...[`https://www.youtube.com/watch?v=${ID}&t=42s`, `youtu.be/${ID}?si=abc`, `https://m.youtube.com/watch?v=${ID}`],
            ...[`https://music.youtube.com/watch?v=${ID}`, `https://youtube.com/shorts/${ID}`, `http://youtube.com/live/${ID}?a=1`],
            // A mix never ends
            `https://www.youtube.com/watch?v=${ID}&list=RD${ID}`,
        ]) {
            expect(readLink(link), link).toStrictEqual(VIDEO);
        }

        for (const link of [
            `https://www.youtube.com/playlist?list=${LIST}`,
            `https://www.youtube.com/watch?v=${ID}&list=${LIST}&index=3`,
            `https://music.youtube.com/playlist?list=${LIST}&si=x`,
        ]) {
            expect(readLink(link), link).toStrictEqual({ kind: 'list', url: `https://www.youtube.com/playlist?list=${LIST}` });
        }
    });

    it('should not take anything else', () => {
        for (const link of [
            ...['', 'hello', 'https://example.com/watch?v=dQw4w9WgXcQ', 'https://youtube.com.example.com/watch?v=dQw4w9WgXcQ'],
            ...['https://www.youtube.com/@triana', 'https://www.youtube.com/playlist?list=RDabcdefghijk', 'file:///etc/passwd'],
            ...['https://www.youtube.com/watch?v=--exec=ls', 'https://youtube.com@example.com/watch?v=dQw4w9WgXcQ'],
        ]) {
            expect(readLink(link), link).toBeUndefined();
        }
    });

    it('should read many at once, each one once', () => {
        expect(readLinks(`youtu.be/${ID}\n${VIDEO.url}, nothing`)).toStrictEqual({ links: [VIDEO], wrong: ['nothing'] });
    });
});

describe('What is written under a video', () => {
    it('should read the ways in which people write it', () => {
        const wanted = [
            { start: 0, text: 'Abre la puerta' },
            { start: 588, text: 'Luminosa mañana' },
            { start: 3_671, text: '99 lunas (con Lole)' },
        ];

        for (const text of [
            '0:00 Abre la puerta\n9:48 Luminosa mañana\n1:01:11 99 lunas (con Lole)',
            'Tracklist:\n\n01. [00:00] - Abre la puerta\n02. [09:48] - Luminosa mañana\n03. [01:01:11] - 99 lunas (con Lole)\n\nSubscribe!',
            '1. Abre la puerta 00:00\n2. Luminosa mañana 09:48\n3. 99 lunas (con Lole) 61:11',
            '(00:00 - 09:48) 1 Abre la puerta\r\n(09:48 - 1:01:11) 2 Luminosa mañana\r\n(1:01:11 – 1:05:00) 3 99 lunas (con Lole)',
            '► 00:00 | Abre la puerta\n► 09:48 | Luminosa mañana\n► 01:01:11 | 99 lunas (con Lole)',
        ]) {
            expect(readTracklist(text, 4000), text).toStrictEqual(wanted);
        }
    });

    it('should not take what is not a list of songs', () => {
        expect(readTracklist('The solo of 3:15 is great')).toStrictEqual([]);
        expect(readTracklist('Live at 20:30\nDoors at 21:00')).toStrictEqual([]);
        // How long each one is, and not where it starts
        expect(readTracklist('Uno 3:15\nDos 2:10\nTres 1:05')).toStrictEqual([]);
        expect(readTracklist('0:00 Uno\n9:00 Dos', 300)).toStrictEqual([]);
        expect(readTracklist('0:00\n9:00')).toStrictEqual([]);
    });

    it('should know who sings each one', () => {
        expect(nameSongs(['Triana - Abre la puerta', 'Smash – El garrotín'])).toStrictEqual([
            { artist: 'Triana', title: 'Abre la puerta' },
            { artist: 'Smash', title: 'El garrotín' },
        ]);
        expect(nameSongs(['Una - Triana', 'Otra - Triana'])).toStrictEqual([
            { artist: 'Triana', title: 'Una' },
            { artist: 'Triana', title: 'Otra' },
        ]);
        // Of several, and one of them comes back
        expect(nameSongs(['Fade - Knowmadic', 'Nomad - Saiko', 'Faces - Knowmadic']).map(({ artist }) => artist)).toStrictEqual([
            ...['Knowmadic', 'Saiko', 'Knowmadic'],
        ]);
        expect(nameSongs(['Knowmadic - Fade', 'Saiko - Nomad', 'Knowmadic - Faces'])[1]).toStrictEqual({ artist: 'Saiko', title: 'Nomad' });
        expect(nameSongs(['Sevilla - Parte 1', 'Sevilla - Parte 2'], 'Triana').map(({ artist }) => artist)).toStrictEqual([
            undefined,
            undefined,
        ]);
        expect(nameSongs(['Una', 'Dos', 'Tres - Parte 2']).at(-1)).toStrictEqual({ title: 'Tres - Parte 2' });
        expect(nameSongs(['A - 1', 'B - 2', 'C - 3', 'D - 4', 'Outro']).at(-1)).toStrictEqual({ title: 'Outro' });
    });
});

describe('What a video is', () => {
    it('should read the name of a record', () => {
        expect(readRecordName('Triana - El patio (1975) [Full Album]')).toStrictEqual({
            ...{ artist: 'Triana', title: 'El patio', released: '1975' },
        });
        expect(readRecordName('TRIANA | "Hijos del agobio" | 1977 | Disco completo HD')).toMatchObject({
            ...{ artist: 'TRIANA', released: '1977' },
        });
        expect(readRecordName('Album - El patio')).toStrictEqual({ title: 'El patio' });
        expect(readRecordName('1984')).toStrictEqual({ title: '1984' });
    });

    it('should be one song', () => {
        expect(readVideo(getVideo({ title: 'Triana - Abre la puerta ft. Lole (Official Video)', channel: 'Fonomusic' }))).toMatchObject({
            ...{ title: 'Abre la puerta (feat. Lole)', artist: 'Triana' },
            pieces: [{ video: ID, title: 'Abre la puerta (feat. Lole)', artists: ['Triana'] }],
        });
        expect(readVideo(getVideo({ channel: 'Triana - Topic' }))).toMatchObject({ artist: 'Triana', title: 'Abre la puerta' });
        expect(readVideo(getVideo({ title: 'Abre la puerta - Triana' }))).toMatchObject({ artist: 'Triana', title: 'Abre la puerta' });
        expect(
            readVideo(getVideo({ track: 'Tu frialdad', artists: ['Triana', 'Lole'], album: 'Sombra y luz', release_year: 1979 })),
        ).toMatchObject({
            ...{ title: 'Sombra y luz', artist: 'Triana', released: '1979' },
            pieces: [{ title: 'Tu frialdad', artists: ['Triana', 'Lole'] }],
        });
    });

    it('should be a whole record, with its marks of time', () => {
        const description = '00:00 Abre la puerta\n09:48 Luminosa mañana ft. Lole';
        const record = readVideo(getVideo({ title: 'Triana - El patio (1975) Full Album', description, channel: 'Rock', duration: 900 }));

        expect(record).toStrictEqual({
            ...{ title: 'El patio', artist: 'Triana', released: '1975', license: undefined },
            pieces: [
                { video: ID, title: 'Abre la puerta', artists: ['Triana'], start: 0, end: 588 },
                { video: ID, title: 'Luminosa mañana (feat. Lole)', artists: ['Triana'], start: 588, end: undefined },
            ],
        });
    });

    it('should use the chapters when they say more', () => {
        const chapters = [
            { start_time: 0, title: '<Untitled Chapter 1>' },
            { start_time: 5, title: 'Triana - Una' },
            { start_time: 90, title: 'Smash - Dos' },
        ];
        const record = readVideo(getVideo({ title: 'Rock andaluz', chapters, license: 'Creative Commons' }));

        expect(record).toMatchObject({ title: 'Rock andaluz', artist: undefined, license: 'Creative Commons' });
        expect(record.pieces.map(({ artists, start }) => [artists[0], start])).toStrictEqual([
            ['Triana', 5],
            ['Smash', 90],
        ]);
    });

    it('should make a record of a list', () => {
        const songs = ['Una', 'Dos'].map((track) =>
            getVideo({ title: track, track, artist: 'Triana, Lole', album: 'El patio', release_year: 1975 }),
        );

        expect(readList('Album - El patio', songs)).toMatchObject({ title: 'El patio', artist: 'Triana', released: '1975' });
        expect(readList('Triana - El patio (1975)', [getVideo({ channel: 'Rockero' }), getVideo({ channel: 'Otro' })])).toMatchObject({
            ...{ title: 'El patio', artist: 'Triana', released: '1975' },
        });
        expect(
            readList('Rock andaluz', [getVideo({ title: 'Triana - Una' }), getVideo({ title: 'Smash - Dos' })]),
        ).toMatchObject({ title: 'Rock andaluz', artist: undefined, pieces: [{ artists: ['Triana'] }, { artists: ['Smash'] }] });
    });
});
