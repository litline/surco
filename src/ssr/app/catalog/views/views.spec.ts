import { TestBed } from '@angular/core/testing';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { CatalogView } from '@package';

import { ViewsStore } from '../stores/views.store';

import { ViewsPage } from './views';

const POP: CatalogView = {
    ...{ id: 'pop', name: 'Pop', tracks: 2, order: 'title' },
    filter: { genres: ['Pop'], decades: [1960], artists: ['triana'] },
};
const NIGHT: CatalogView = { id: 'night', name: 'Noche', tracks: 1, order: 'published', filter: { moods: ['noche'] } };

describe('ViewsPage', () => {
    const api = getApi();
    const render = async (views = [POP, NIGHT]) => {
        api.views.list.mockResolvedValue(views);
        await TestBed.inject(ViewsStore).load();
        const screen = getScreen(TestBed.createComponent(ViewsPage));
        await screen.settle();
        const names = () => screen.all('.row__name a').map((one) => one.textContent);

        return { ...screen, names };
    };

    beforeEach(() => TestBed.configureTestingModule({ providers: provideAppTesting(api) }));
    afterEach(() => document.body.replaceChildren());

    it('should show what each one asks for, and where to change it', async () => {
        const { text, press, all } = await render();
        expect(text()).toContain('2 canciones · Años 1960 · Pop');
        await press('Opciones de Pop');
        expect(all<HTMLAnchorElement>('ll-menu a')[0].search).toBe(
            '?genres=Pop&decades=1960&artists=triana&order=title&view=pop',
        );
    });

    it('should put them in order, and leave them when it can not be', async () => {
        const { names, all, settle, text } = await render();
        const down = () =>
            all('button[llReorderHandle]')[0].dispatchEvent(
                new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true }),
            );
        api.views.order.mockResolvedValue();
        down();
        await settle();
        expect(api.views.order).toHaveBeenCalledWith(['night', 'pop']);
        expect(names()).toStrictEqual(['Noche', 'Pop']);
        api.views.order.mockRejectedValue(new Error('down'));
        down();
        await settle();
        expect(names()).toStrictEqual(['Noche', 'Pop']);
        expect(text()).toContain('No se ha podido hacer');
    });

    it('should change its name, and delete it', async () => {
        const { press, write, names, all, settle } = await render();
        const choose = async (index: number) => {
            await press('Opciones de Pop');
            all('ll-menu button')[index].dispatchEvent(new MouseEvent('click', { bubbles: true }));
            await settle();
        };
        api.views.update.mockResolvedValue({ ...POP, name: 'Popular' });
        await choose(0);
        await write('Nombre', 'Popular');
        await press('Guardar');
        expect(api.views.update).toHaveBeenCalledWith('pop', { name: 'Popular', text: '', order: 'title', limit: 0 });
        expect(names()).toStrictEqual(['Popular', 'Noche']);

        api.views.delete.mockResolvedValue();
        api.views.list.mockResolvedValue([NIGHT]);
        await press('Opciones de Popular');
        all('ll-menu button')[2].dispatchEvent(new MouseEvent('click', { bubbles: true }));
        await settle();
        await press('Borrar');
        expect(api.views.delete).toHaveBeenCalledWith('pop');
        expect(names()).toStrictEqual(['Noche']);
    });

    it('should offer the rankings that are not there yet', async () => {
        const popular: CatalogView = { ...POP, id: 'popular', name: 'Populares', filter: {}, order: 'popular', limit: 50 };
        const { all, press, text, names } = await render([popular, { ...POP, order: 'month' }]);
        const offered = () => all('.ready button').map((one) => one.textContent!.replace('add', '').trim());

        expect(text()).toContain('2 canciones · Lo que escucha más gente');
        // The one that is there has a filter: it is another one
        expect(offered()).toStrictEqual(['Más escuchadas', 'En subida', 'Favoritas de todos']);
        api.views.create.mockRejectedValueOnce(Object.assign(new Error(), { code: 'VIEW_EXISTS' }));
        await press('En subida');
        expect(text()).toContain('Ya hay una vista con ese nombre');
        const rising: CatalogView = { ...popular, id: 'rising', name: 'En subida', order: 'rising', limit: 25 };
        api.views.create.mockResolvedValue(rising);
        api.views.list.mockResolvedValue([popular, rising]);
        await press('En subida');
        expect(api.views.create).toHaveBeenLastCalledWith({
            ...{ name: 'En subida', text: 'Cada vez las escucha más gente' },
            ...{ filter: {}, order: 'rising', limit: 25 },
        });
        expect(names()).toStrictEqual(['Populares', 'En subida']);
        expect(offered()).toStrictEqual(['Más escuchadas', 'Favoritas de todos']);
    });

    it('should say that there is none', async () => {
        expect((await render([])).text()).toContain('guárdalas en Inicio');
        api.views.list.mockRejectedValue(new Error('down'));
        await TestBed.inject(ViewsStore).load();
        const screen = getScreen(TestBed.createComponent(ViewsPage));
        await screen.settle();
        expect(screen.text()).toContain('Algo ha fallado');
    });
});
