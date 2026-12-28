import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { FakeAudio } from '@mocks/audio.mock';
import { getScreen } from '@mocks/screen.mock';

import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { CatalogStore } from '../catalog/stores/catalog.store';

import { AUDIO } from '../player/player.store';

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

    beforeEach(() =>
        TestBed.configureTestingModule({
            providers: [provideAppTesting(api), { provide: AUDIO, useValue: () => new FakeAudio() }],
        }),
    );

    it('should ask to enter, and say that it was not possible', async () => {
        api.me.mockRejectedValue(Object.assign(new Error('no'), { status: 401 }));
        const { text, fixture, settle } = await render();
        expect(text()).toContain('Tu música, para los tuyos');

        fixture.componentRef.setInput('login', 'failed');
        await settle();
        expect(document.querySelector('ll-alert')).not.toBeNull();
    });

    it('should offer the app of this device in a browser, and not inside of it', async () => {
        const anonymous = Object.assign(new Error('no'), { status: 401 });
        api.me.mockRejectedValue(anonymous);
        const linux = { system: 'linux', name: 'x', version: '1.0.0', size: 80_000_000, publishedAt: '' } as const;
        api.installers.mockResolvedValue([
            { ...linux, format: 'AppImage', url: 'http://github/x.AppImage' },
            { ...linux, system: 'android', format: 'apk', url: 'http://github/x.apk' },
        ]);
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 16)');
        await TestBed.inject(InstallersStore).load();
        const { all } = await render();
        expect(all<HTMLAnchorElement>('app-get-app a').map(({ href }) => href)).toStrictEqual([
            'http://github/x.apk',
            'http://github/x.AppImage',
        ]);

        vi.stubGlobal('isTauri', true);
        document.body.replaceChildren();
        const inside = await render();
        expect(inside.all('app-get-app')).toHaveLength(0);
        // It is the browser of the user who asks for the password
        const enter = inside.button('Entrar');
        enter.addEventListener('click', (event) => event.preventDefault());
        await inside.press('Entrar');
        expect(inside.text()).toContain('navegador');
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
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
        expect(all('.app-nav__label').map((item) => item.textContent)).toStrictEqual([
            'Inicio',
            'Artistas',
            'Buscar',
            'Explorar',
            'Tuyo',
            'Descargado',
        ]);
        // Nothing plays yet
        expect(all('app-player-bar')).toHaveLength(0);
    });

    it('should show its screens to who keeps the catalogue', async () => {
        api.me.mockResolvedValue(ADA_ME);
        api.catalog.get.mockResolvedValue({
            ...{ albums: [], loose: [], trash: [], unfinished: 0, used: 2_000_000 },
            space: { limit: 5_000_000, free: 3_000_000 },
        });
        await TestBed.inject(CatalogStore).load();
        const { text, all } = await render();

        expect(all('.app-nav__item').map((item) => item.getAttribute('aria-current'))).toStrictEqual([
            'page',
            null,
            null,
            null,
            null,
            null,
            null,
            null,
        ]);
        expect(text()).toContain('Tu música ocupa 2 MB');
        expect(text()).toContain('Quedan 3 MB');
    });
});
