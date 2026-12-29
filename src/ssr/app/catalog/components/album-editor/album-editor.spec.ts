import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { getApi, PATIO } from '@mocks/api.mock';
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
    const render = async () => {
        const api = getApi();
        api.catalog.vocabulary.mockResolvedValue({
            suggestions: false,
            ...{ artists: ['Triana', 'Smash'], aliases: [], genres: ['Rock', 'Flamenco'], moods: [], tags: [] },
        });
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(CatalogStore).loadVocabulary();
        const fixture = TestBed.createComponent(Screen);
        const screen = getScreen(fixture);
        const change = async (label: string, index: number, value: string) => {
            const input = screen.all<HTMLInputElement>(`input[aria-label="${label}"]`)[index];
            input.value = value;
            input.dispatchEvent(new Event('change'));
            await screen.settle();
        };
        await screen.settle();

        return { ...screen, change, album: fixture.componentInstance.album };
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
});
