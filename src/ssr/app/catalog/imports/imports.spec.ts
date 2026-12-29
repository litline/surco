import { TestBed } from '@angular/core/testing';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Import } from '@package';

import { ImportsStore } from '../stores/imports.store';

import { ImportsPage } from './imports';

const VIDEO = 'https://www.youtube.com/watch?v=aaaaaaaaaaa';
const LIST = 'https://www.youtube.com/playlist?list=PLabcdefghijk';
const getImport = (changes: Partial<Import> = {}): Import => ({
    ...{ id: 'one', url: VIDEO, kind: 'video', state: 'waiting', albums: [], createdAt: '2026-12-29T10:00:00.000Z' },
    ...changes,
});

describe('ImportsPage', () => {
    const render = async (imports: Import[] = [], workerAt?: string) => {
        const api = getApi();
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        api.imports.list.mockResolvedValue({ imports, workerAt });
        await TestBed.inject(ImportsStore).load();
        const fixture = TestBed.createComponent(ImportsPage);
        const screen = getScreen(fixture);
        await screen.settle();

        return { api, fixture, ...screen };
    };

    afterEach(() => {
        vi.useRealTimers();
        document.body.replaceChildren();
    });

    it('should say what each link is, and put them in the line', async () => {
        const { api, write, press, text, button } = await render();
        expect(text()).toContain('No hay enlaces en la cola');
        await write('Enlaces', `${VIDEO}\nhttps://example.com`);
        expect(text()).toContain('No son vídeos ni listas de YouTube: https://example.com');
        expect(button('Añadir a la cola').disabled).toBe(true);

        await write('Enlaces', `youtu.be/aaaaaaaaaaa\n${LIST}`);
        expect(text()).toContain(`Vídeo ${VIDEO}`);
        expect(text()).toContain(`Lista ${LIST}`);
        api.imports.add.mockResolvedValue({ added: 2 });
        api.imports.list.mockResolvedValue({ imports: [getImport()] });
        await press('Añadir a la cola');
        expect(api.imports.add).toHaveBeenCalledWith([VIDEO, LIST]);
        expect(text()).toContain('Enlaces añadidos: 2');
        expect(text()).toContain('En espera');
        // Nobody has ever come for them
        expect(text()).toContain('Ningún programa está recogiendo los enlaces');
    });

    it('should show how each one goes, and let somebody try again', async () => {
        const { api, text, press, all } = await render(
            [
                getImport({ id: 'a', state: 'working', kind: 'list', title: 'Rock andaluz', done: 3, total: 12, by: 'Ada' }),
                getImport({ id: 'b', state: 'done', title: 'El patio', albums: [{ id: 'patio', title: 'El patio', state: 'draft' }] }),
                getImport({ id: 'c', state: 'failed', title: 'Smash', error: 'BLOCKED' }),
            ],
            new Date().toISOString(),
        );
        expect(text()).toContain('3 de 12 canciones');
        expect(text()).toContain('YouTube no quiere contestar por ahora');
        expect(text()).not.toContain('Ningún programa');
        expect(all<HTMLAnchorElement>('.albums a')[0].pathname).toBe('/catalog/albums/patio');

        api.imports.retry.mockResolvedValue();
        await press('Reintentar Smash');
        expect(api.imports.retry).toHaveBeenCalledWith('c');
        api.imports.delete.mockResolvedValue();
        api.imports.list.mockResolvedValue({ imports: [] });
        await press('Quitar El patio de la cola');
        expect(api.imports.delete).toHaveBeenCalledWith('b');
        expect(text()).toContain('No hay enlaces en la cola');
    });

    it('should look again only while something moves', async () => {
        vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
        const { api, fixture } = await render([getImport({ state: 'working' })], new Date().toISOString());
        const asked = api.imports.list.mock.calls.length;
        api.imports.list.mockResolvedValue({ imports: [getImport({ state: 'done' })] });
        await vi.advanceTimersByTimeAsync(5000);
        expect(api.imports.list).toHaveBeenCalledTimes(asked + 1);
        await vi.advanceTimersByTimeAsync(20_000);
        expect(api.imports.list).toHaveBeenCalledTimes(asked + 1);
        fixture.destroy();
    });

    it('should say when it could not be loaded', async () => {
        const { api } = await render();
        api.imports.list.mockRejectedValue(new Error('down'));
        await TestBed.inject(ImportsStore).load();
        const screen = getScreen(TestBed.createComponent(ImportsPage));
        await screen.settle();
        expect(screen.text()).toContain('Algo ha fallado');
    });
});
