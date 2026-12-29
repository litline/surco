import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { getApi, getPeople, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { IAlbumDraft } from '../../../../../music/album-draft.interface';
import { ICleaning } from '../../../../../music/cleaning.interface';

import { toDraft } from '../../functions/album-form.function';
import { CatalogStore } from '../../stores/catalog.store';
import { AlbumEditor } from '../album-editor/album-editor';

const DIRTY: IAlbumDraft = {
    ...toDraft(PATIO),
    songs: ['01. Abre la puerta (con Smash)', '02. Luminosa mañana (dubplate)', 'Todo - Es de color'].map((title, index) => ({
        ...{ ...toDraft(PATIO).songs[0], key: `${index}`, title, track: index + 1 },
        fileName: `Lole - ${title}.mp3`,
    })),
};

@Component({
    imports: [AlbumEditor],
    template: '<app-album-editor [several]="true" [(album)]="album" (cleanAll)="all.set($event)" />',
})
class Screen {
    public readonly album = signal(DIRTY);
    public readonly all = signal<ICleaning | undefined>(undefined);
}

describe('TitleCleaner', () => {
    const render = async () => {
        const api = getApi();
        api.catalog.vocabulary.mockResolvedValue({
            ...{ artists: ['Triana'], aliases: [], people: getPeople('Triana'), genres: [], moods: [], tags: [], suggestions: false },
        });
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(CatalogStore).loadVocabulary();
        const fixture = TestBed.createComponent(Screen);
        const screen = getScreen(fixture);
        await screen.settle();
        const { album, all } = fixture.componentInstance;

        return { ...screen, album, everything: all, titles: () => album().songs.map(({ title }) => title) };
    };

    it('should clean with a button, say how it was, and undo it', async () => {
        const screen = await render();
        expect(screen.text()).not.toContain('Por mirar');

        await screen.press('Limpiar lo seguro');
        expect(screen.text()).toContain('Por mirar, no se han tocado: Todo - Es de color');
        expect(screen.titles().slice(0, 2)).toStrictEqual(['Abre la puerta (con Smash)', 'Luminosa mañana (dubplate)']);
        expect(screen.text()).toContain('Canciones limpiadas: 2 de 3');
        expect(screen.all('.song__was')[0].textContent).toBe('01. Abre la puerta (con Smash)');

        await screen.press('Invitados a Artistas · 1');
        expect(screen.album().songs[0]).toMatchObject({ title: 'Abre la puerta', artists: ['Triana', 'Smash'] });
        await screen.press('Número delante · 2');
        expect(screen.titles()[0]).toBe('01. Abre la puerta');

        await screen.press('Usar en todos los discos');
        expect(screen.everything()?.rules).toContain('guests');

        await screen.press('Deshacer');
        expect(screen.titles()).toStrictEqual(DIRTY.songs.map(({ title }) => title));
        expect(screen.all('.song__was')).toHaveLength(0);
    });

    it('should show what a replacement would do before doing it', async () => {
        const screen = await render();

        await screen.write('Buscar en los títulos', 'dubplate');
        expect(screen.all('.song__will').map((one) => one.textContent)).toStrictEqual(['Quedará: 02. Luminosa mañana']);
        expect(screen.titles()[1]).toContain('dubplate');

        await screen.press('Cambiar 1');
        expect(screen.titles()[1]).toBe('02. Luminosa mañana');
        expect(screen.all('.song__will')).toHaveLength(0);
        expect(screen.text()).toContain('Sin «dubplate»');
        screen.all('app-title-cleaner .ll-tag__remove')[0].click();
        await screen.settle();
        expect(screen.titles()[1]).toContain('dubplate');

        screen.all<HTMLInputElement>('app-title-cleaner input[type=checkbox]')[0].click();
        await screen.write('Buscar en los títulos', '(');
        expect(screen.text()).toContain('Esa expresión no está completa');
        await screen.write('Buscar en los títulos', '^\\d+');
        await screen.write('Cambiar por', 'n');
        await screen.press('Cambiar 2');
        expect(screen.titles()[0]).toBe('n. Abre la puerta (con Smash)');
        expect(screen.text()).toContain('«^\\d+» por «n»');
    });

    it('should read the songs with a pattern', async () => {
        const screen = await render();

        await screen.write('Patrón', 'título');
        expect(screen.text()).toContain('Le falta algún campo');
        await screen.write('Patrón', '%artista% - %título%');
        expect(screen.text()).toContain('Quedará: Es de color');
        await screen.press('Leer 1');
        expect(screen.album().songs[2]).toMatchObject({ title: 'Es de color', artists: ['Todo'] });

        screen.all('app-title-cleaner .ll-tag__remove')[0].click();
        await screen.settle();
        expect(screen.album().songs[2]).toMatchObject({ title: 'Todo - Es de color', artists: ['Triana'] });
    });
});
