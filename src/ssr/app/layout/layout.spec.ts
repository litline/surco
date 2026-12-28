import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { SessionStore } from '@common/stores/session.store';

import { CatalogStore } from '../catalog/stores/catalog.store';

import { Layout } from './layout';

describe('Layout', () => {
    const api = getApi();
    const render = async () => {
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(Layout);
        const screen = getScreen(fixture);
        await screen.settle();

        return { ...screen, fixture };
    };

    beforeEach(() => TestBed.configureTestingModule({ providers: provideAppTesting(api) }));

    it('should ask to enter, and say that it was not possible', async () => {
        api.me.mockRejectedValue(Object.assign(new Error('no'), { status: 401 }));
        const { text, fixture, settle } = await render();
        expect(text()).toContain('Tu música, para los tuyos');

        fixture.componentRef.setInput('login', 'failed');
        await settle();
        expect(document.querySelector('ll-alert')).not.toBeNull();
    });

    it('should tell who has no invitation', async () => {
        api.me.mockResolvedValue({ ...ADA_ME, permissions: [] });

        expect((await render()).text()).toContain('La cuenta ada@example.com todavía no puede escuchar');
    });

    it('should try again when it does not answer', async () => {
        api.me.mockRejectedValue(Object.assign(new Error('down'), { status: 503 }));
        const { text, press, all } = await render();
        expect(text()).toContain('Surco no responde');

        api.me.mockResolvedValue({ ...ADA_ME, permissions: ['use'] });
        await press('Reintentar');
        expect(text()).not.toContain('Surco no responde');
        // Whoever only listens has one screen
        expect(all('app-nav')).toHaveLength(0);
    });

    it('should show its screens to who keeps the catalogue', async () => {
        api.me.mockResolvedValue(ADA_ME);
        api.catalog.get.mockResolvedValue({ albums: [], loose: [], trash: [], unfinished: 0, used: 2_000_000 });
        await TestBed.inject(CatalogStore).load();
        const { text, all } = await render();

        expect(all('.app-nav__item').map((item) => item.getAttribute('aria-current'))).toStrictEqual([
            'page',
            null,
            null,
        ]);
        expect(text()).toContain('Tu música ocupa 2 MB');
    });
});
