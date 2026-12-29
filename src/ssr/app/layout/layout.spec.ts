import { TestBed } from '@angular/core/testing';

import { Installer } from '@package';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { FakeAudio } from '@mocks/audio.mock';
import { getScreen } from '@mocks/screen.mock';

import { InstallersStore } from '@common/stores/installers.store';
import { PageVersionStore } from '@common/stores/page-version.store';
import { SessionStore } from '@common/stores/session.store';

import { CatalogStore } from '../catalog/stores/catalog.store';

import { AUDIO } from '../player/player.store';

import { Layout } from './layout';

const { getVersion } = vi.hoisted(() => ({ getVersion: vi.fn<() => Promise<string>>() }));

vi.mock('@tauri-apps/api/app', () => ({ getVersion }));

describe('Layout', () => {
    const api = getApi();
    const render = async () => {
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(Layout);
        const screen = getScreen(fixture);
        await screen.settle();

        return { ...screen, fixture };
    };

    beforeEach(() => {
        getVersion.mockResolvedValue('1.0.0');
        TestBed.configureTestingModule({
            providers: [provideAppTesting(api), { provide: AUDIO, useValue: () => new FakeAudio() }],
        });
    });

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
        expect(all<HTMLAnchorElement>('app-get-app a').map(({ href, target }) => [href, target])).toStrictEqual([
            ['http://github/x.apk', '_blank'],
            ['http://github/x.AppImage', '_blank'],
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

    it('should say once that there is a new app, inside of the one of before', async () => {
        const app = { system: 'linux', name: 'x', version: '1.10.0', size: 1, publishedAt: '' } as const;
        const last: Installer[] = [
            { ...app, format: 'AppImage', url: 'http://github/x.AppImage' },
            { ...app, format: 'deb', url: 'http://github/x.deb' },
            { ...app, format: 'apk', system: 'android', url: 'http://github/x.apk' },
        ];
        localStorage.removeItem('surco-app-seen');
        api.me.mockResolvedValue(ADA_ME);
        api.installers.mockResolvedValue(last);
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');
        vi.stubGlobal('isTauri', true);
        getVersion.mockResolvedValue('1.9.0');
        const store = TestBed.inject(InstallersStore);
        await store.load();
        const { all, text, press, settle } = await render();
        await vi.waitFor(async () => {
            await settle();
            expect(text()).toContain('Hay una versión nueva: 1.10.0');
        });
        // Only the ones of this system
        expect(all<HTMLAnchorElement>('app-new-app a').map(({ href }) => href)).toStrictEqual([
            'http://github/x.deb',
            'http://github/x.AppImage',
        ]);

        await press('Ahora no');
        expect(all('.layout__news')).toHaveLength(0);
        expect(store.newer()).toHaveLength(2);

        // Until there is another one. The app has been open since then
        api.installers.mockResolvedValue(last.map((one) => ({ ...one, version: '1.11.0' })));
        vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60 * 60_000);
        document.dispatchEvent(new Event('visibilitychange'));
        await vi.waitFor(async () => {
            await settle();
            expect(text()).toContain('1.11.0');
        });
        localStorage.removeItem('surco-app-seen');
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('should not offer to an old Android what it can not install', async () => {
        const apk = { system: 'android', format: 'apk', name: 'x', version: '1.0.0', size: 1, publishedAt: '' } as const;
        api.me.mockRejectedValue(Object.assign(new Error('no'), { status: 401 }));
        api.installers.mockResolvedValue([{ ...apk, url: 'http://github/x.apk' }]);
        const agent = vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Android 13; Mobile) Firefox/146');
        await TestBed.inject(InstallersStore).load();
        const { all, text, settle } = await render();
        await vi.waitFor(async () => {
            await settle();
            expect(text()).toContain('Se instala desde el menú del navegador');
        });
        expect(TestBed.inject(InstallersStore).recommended()).toBeUndefined();
        // For another phone
        expect(all('app-get-app a').map((one) => one.textContent!.trim())).toStrictEqual(['Android (desde la 14)']);
        agent.mockRestore();
    });

    it('should say that the page is old, to whoever has not closed it', async () => {
        const health = { code: 200, timestamp: '', uptime: 1 };
        api.me.mockResolvedValue(ADA_ME);
        api.installers.mockResolvedValue([]);
        const { all, text, press, settle } = await render();
        const back = async (version: string, hours: number) => {
            api.healthCheck.mockResolvedValue({ ...health, version });
            const now = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + hours * 60 * 60_000);
            document.dispatchEvent(new Event('visibilitychange'));
            await settle();
            now.mockRestore();
        };

        await back(TestBed.inject(PageVersionStore).page, 1);
        expect(all('.layout__news')).toHaveLength(0);
        await back('99.0.0', 2);
        expect(text()).toContain('Hay una versión nueva de Surco');

        await press('Ahora no');
        await back('99.0.0', 3);
        expect(all('.layout__news')).toHaveLength(0);
        await back('99.1.0', 4);
        expect(all('.layout__news')).toHaveLength(1);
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
