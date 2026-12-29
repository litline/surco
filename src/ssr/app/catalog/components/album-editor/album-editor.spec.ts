import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { getApi, getPeople, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { toDraft } from '../../functions/album-form.function';
import { toCreate, toUpdate } from '../../functions/album-form.function';
import { CatalogStore } from '../../stores/catalog.store';

import { AlbumEditor } from './album-editor';

@Component({ imports: [AlbumEditor], template: '<app-album-editor [checked]="true" [(album)]="album" />' })
class Screen {
    public readonly album = signal(toDraft(PATIO));
}

describe('AlbumEditor', () => {
    const render = async (suggestions = false) => {
        const api = getApi();
        api.catalog.vocabulary.mockResolvedValue({
            suggestions,
            ...{ artists: ['Triana', 'Smash'], aliases: [], people: getPeople('Triana', 'Smash'), genres: ['Rock', 'Flamenco'], moods: [], tags: [] },
        });
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(CatalogStore).loadVocabulary();
        const fixture = TestBed.createComponent(Screen);
        const screen = getScreen(fixture);
        const change = async (label: string, index: number, value: string) => {
            const input = screen.all<HTMLInputElement>(`[aria-label="${label}"]`)[index];
            input.value = value;
            input.dispatchEvent(new Event('change'));
            await screen.settle();
        };
        await screen.settle();

        return { ...screen, api, change, album: fixture.componentInstance.album };
    };

    it('should write about the record, with what is already known', async () => {
        const screen = await render();

        await screen.pick('Artista', 'sma');
        await screen.write('Publicación', '1975-04');
        await screen.write('Créditos', 'Gonzalo García-Pelayo');
        await screen.write('Licencia', 'Propia');
        await screen.pick('Géneros', 'fla');
        expect(screen.album()).toMatchObject({
            ...{ artist: 'Smash', released: '1975-04', credits: 'Gonzalo García-Pelayo', license: 'Propia' },
            songs: [{ genres: ['Rock', 'Flamenco'] }, { genres: ['Rock', 'Flamenco'] }],
        });

        // It is not known, so it can be new
        await screen.pick('Estados de ánimo', 'Noche');
        expect(screen.album().songs[1].moods).toStrictEqual(['Noche']);

        screen.all('.ll-tag__remove')[0].click();
        await screen.settle();
        expect(screen.album().songs[0].genres).toStrictEqual(['Flamenco']);
    });

    it('should write about each song', async () => {
        const screen = await render();

        await screen.change('Título de la canción', 0, 'Abre la puerta, niña');
        await screen.change('Artistas de la canción', 0, 'Triana; Smash;');
        expect(screen.album().songs[0]).toMatchObject({ title: 'Abre la puerta, niña', artists: ['Triana', 'Smash'] });

        await screen.change('Pista', 0, '3');
        expect(screen.album().songs.map(({ key, track }) => [key, track])).toStrictEqual([
            ['two', 2],
            ['one', 3],
        ]);
        expect(screen.text()).toContain('Pistas que faltan: 1');
        await screen.change('Pista', 0, '0');
        expect(screen.album().songs.at(-1)).toMatchObject({ key: 'two', track: undefined });

        await screen.press('Más de Luminosa mañana');
        const number = async (label: string, value: string) => {
            screen.field(label).value = value;
            screen.field(label).dispatchEvent(new Event('change'));
            await screen.settle();
        };
        await number('Año de la canción', '1974');
        await number('Disco', '2');
        expect(screen.album().songs[1]).toMatchObject({ key: 'two', year: 1974, disc: 2 });
        expect(screen.text()).toContain('Disco 2');
        await screen.press('Más de Luminosa mañana');
        expect(screen.all('.song__details')).toHaveLength(0);

        await screen.change('Título de la canción', 0, '');
        expect(screen.text()).toContain('Hay canciones sin título');
    });

    it('should ask which one it is when several have the same name, and create one more', async () => {
        const screen = await render();
        const people = getPeople({ name: 'Triana', albums: 12, genres: ['Rock'], from: 1975, to: 1983 }, { name: 'Triana', detail: 'Chile' });
        screen.api.catalog.vocabulary.mockResolvedValue({
            ...{ artists: [], aliases: [], people, genres: [], moods: [], tags: [], suggestions: false },
        });
        const catalog = TestBed.inject(CatalogStore);
        await catalog.loadVocabulary();
        screen.album.update(({ who: _who, ...album }) => album);
        await screen.settle();

        expect(screen.text()).toContain('Hay varios artistas que se llaman «Triana»');
        expect(screen.text()).toContain('12 discos · Rock · 1975–1983');
        expect(toUpdate(screen.album(), catalog.people()).artist).toStrictEqual({ id: 'triana', unsure: true });
        await screen.press('Triana (Chile)');
        expect(screen.text()).not.toContain('Hay varios artistas');
        expect(screen.album()).toMatchObject({ artist: 'Triana (Chile)', songs: [{ artists: ['Triana (Chile)'] }, {}] });
        expect(toUpdate(screen.album(), catalog.people()).artist).toStrictEqual({ id: 'triana-chile-' });

        // From the field, one more. The songs are of the same one
        await screen.write('Artista', 'Triana');
        expect(screen.all('ll-option')).toHaveLength(3);
        screen.all('ll-option')[2].click();
        await screen.settle();
        await screen.write('Qué lo distingue', 'chile');
        expect(screen.text()).toContain('«Triana (chile)» ya existe');
        expect(screen.button('Crear').disabled).toBe(true);
        await screen.write('Qué lo distingue', 'Sevilla; 2010');
        await screen.press('Crear');
        expect(screen.album().artist).toBe('Triana (Sevilla, 2010)');
        expect(toUpdate(screen.album(), catalog.people()).artist).toStrictEqual({ name: 'Triana', detail: 'Sevilla, 2010' });
        expect(screen.text()).toContain('Se crea al guardar');
    });

    it('should suggest who else is in a song', async () => {
        const screen = await render();
        const cell = screen.all<HTMLInputElement>('[aria-label="Artistas de la canción"]')[0];
        expect(screen.all('ll-option')).toHaveLength(0);

        cell.focus();
        cell.value = 'Triana; sma';
        cell.dispatchEvent(new Event('input'));
        await screen.settle();
        expect(screen.all('ll-option')).toHaveLength(1);
        screen.all('ll-option')[0].click();
        await screen.settle();
        expect(screen.album().songs[0].artists).toStrictEqual(['Triana', 'Smash']);
        expect(cell.value).toBe('Triana; Smash');
        // Nobody else is taken for known
        expect(screen.album().songs[1].artists).toStrictEqual(['Triana']);
    });

    it('should ask whether two names are the same person', async () => {
        const screen = await render();
        await screen.change('Artistas de la canción', 0, 'Kami aka Kiki Sound');
        expect(screen.text()).not.toContain('¿Son la misma persona?');
        const { songs } = screen.album();
        screen.album.update((album) => ({ ...album, songs: songs.map(({ raw: _raw, auto: _auto, ...song }) => song) }));
        await screen.settle();
        await screen.press('Otro nombre (aka)');

        const check = screen.all<HTMLInputElement>('.aliases input')[0];
        expect(screen.text()).toContain('Kami también es Kiki Sound');
        expect(toUpdate(screen.album())).not.toHaveProperty('aliases');
        check.click();
        await screen.settle();
        expect(toUpdate(screen.album()).aliases).toStrictEqual([{ artist: 'Kami', other: 'Kiki Sound' }]);
        expect(toCreate(screen.album(), ['1', '2']).aliases).toHaveLength(1);
    });

    it('should put the songs in order with the keyboard', async () => {
        const screen = await render();

        screen.all('.ll-reorder-handle')[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown' }));
        await screen.settle();
        expect(screen.album().songs.map(({ key, track }) => [key, track])).toStrictEqual([
            ['two', 1],
            ['one', 2],
        ]);
    });

    it('should change the year of the songs with the one of the record, and the other way', async () => {
        const screen = await render();
        const years = () => screen.album().songs.map(({ year }) => year);
        const setYear = async (value: string) => {
            screen.field('Año de las canciones').value = value;
            screen.field('Año de las canciones').dispatchEvent(new Event('change'));
            await screen.settle();
        };

        // The record has one, and its songs do not
        expect(screen.text()).toContain('Ninguna canción tiene año. El disco es de 1975.');
        await screen.press('Poner 1975');
        expect(years()).toStrictEqual([1975, 1975]);
        expect(screen.text()).not.toContain('Ninguna canción tiene año');

        // It counts while it is written, once it is a whole year
        await screen.write('Año de las canciones', '197');
        expect(years()).toStrictEqual([1975, 1975]);
        await screen.write('Año de las canciones', '1974');
        expect(years()).toStrictEqual([1974, 1974]);

        await setYear('1975');
        expect(years()).toStrictEqual([1975, 1975]);
        expect(screen.text()).not.toContain('y sus canciones, de');
        await screen.write('Publicación', '1976');
        expect(screen.text()).toContain('El disco es de 1976 y sus canciones, de 1975.');
        await screen.press('Canciones de 1976');
        expect(years()).toStrictEqual([1976, 1976]);

        await setYear('1974');
        await screen.press('Disco de 1974');
        expect(screen.album().released).toBe('1974');
        await setYear('20');
        expect(years()).toStrictEqual([undefined, undefined]);
    });

    it('should show what does not agree, and correct it', async () => {
        const screen = await render();
        const [one, two] = toDraft(PATIO).songs;
        screen.album.update((album) => ({
            ...{ ...album, released: '2000', years: { folder: '1975', songs: '2000' } },
            songs: [
                { ...one, title: 'abre', year: 2000, fileName: '01 - Abre la puerta.mp3', raw: { title: 'abre', artists: ['Triana'], disc: 1, track: 1 } },
                { ...two, year: 2000, fileName: '02 - Luminosa mañana.mp3', genres: [], quality: { format: 'MP3', lossless: false, kbps: 80, khz: 22.1 } },
            ].map((song) => ({ ...song, auto: song.raw })),
        }));
        await screen.settle();

        expect(screen.text()).toContain('no dicen el mismo año: 1975, 2000');
        await screen.press('Es 1975');
        expect(screen.album()).toMatchObject({ released: '1975', songs: [{ year: 1975 }, { year: 1975 }] });
        expect(screen.text()).toContain('Se oyen peor de lo normal: Luminosa mañana');
        expect(screen.text()).toContain('Sonido: MP3 · 80 kbps');

        expect(screen.text()).toContain('abre → Abre la puerta');
        await screen.press('Usar los nombres de los ficheros');
        expect(screen.album().songs[0].title).toBe('Abre la puerta');

        // Only one of the two has it
        expect(screen.text()).toContain('Rock · 1 de 2');
        await screen.press('Poner Rock en todas las canciones');
        expect(screen.album().songs.map(({ genres }) => genres)).toStrictEqual([['Rock'], ['Rock']]);
    });

    it('should keep a note for the ones who keep the catalogue', async () => {
        const screen = await render();

        await screen.write('Nota interna', 'Falta la pista 4');
        expect(screen.album().note).toBe('Falta la pista 4');
    });

    it('should accept what MusicBrainz says, one by one', async () => {
        const screen = await render(true);
        const { api } = screen;
        api.catalog.edition.mockRejectedValueOnce(new Error('No')).mockResolvedValueOnce({}).mockResolvedValueOnce({
            edition: {
                ...{ title: 'El Patio', artist: 'Triana', released: '1975-04-14', official: false, url: 'http://music' },
                songs: [
                    { title: 'Abre la puerta', disc: 1, track: 1, duration: 588 },
                    { title: 'Luminosa Mañana', disc: 1, track: 2, duration: 243 },
                    { title: 'Recuerdos de una noche', disc: 1, track: 3, duration: 284 },
                ],
            },
        });

        await screen.press('Comparar con MusicBrainz');
        expect(screen.text()).toContain('No contesta. Prueba dentro de un rato.');
        await screen.press('Comparar otra vez');
        expect(screen.text()).toContain('No tiene ningún disco que se parezca.');
        await screen.press('Comparar otra vez');
        expect(api.catalog.edition.mock.lastCall![0]).toMatchObject({
            ...{ title: 'El patio', artist: 'Triana' },
            songs: [{ title: 'Abre la puerta', disc: 1, track: 1, duration: 588 }, { track: 2 }],
        });
        expect(screen.text()).toContain('Allí no es un disco oficial.');
        expect(screen.text()).toContain('1-3 Recuerdos de una noche 4:44');
        // Nothing changes by itself
        expect(screen.album().title).toBe('El patio');

        await screen.press('Aceptar 1975-04-14');
        expect(screen.album()).toMatchObject({ title: 'El patio', released: '1975-04-14' });
        await screen.press('Aceptar las 2');
        expect(screen.album()).toMatchObject({ title: 'El Patio', songs: [{}, { title: 'Luminosa Mañana' }] });
        expect(screen.text()).toContain('Dice lo mismo que está escrito.');
    });
});
