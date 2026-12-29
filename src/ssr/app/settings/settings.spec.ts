import { TestBed } from '@angular/core/testing';

import { LlTheme } from '@litline/design/core';

import { Installer } from '@package';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { InstallersStore } from '@common/stores/installers.store';
import { SessionStore } from '@common/stores/session.store';

import { SharingStore } from '../sharing/sharing.store';

import { version } from '../../../../package.json';

import { SettingsPage } from './settings';

const { getVersion } = vi.hoisted(() => ({ getVersion: vi.fn<() => Promise<string>>() }));

vi.mock('@tauri-apps/api/app', () => ({ getVersion }));

describe('SettingsPage', () => {
    const HEALTH = { code: 200, timestamp: '', uptime: 1 };
    const render = async (server: () => Promise<{ version?: string }> = async () => ({}), installers: Installer[] = []) => {
        const api = getApi();
        api.installers.mockResolvedValue(installers);
        api.me.mockResolvedValue(ADA_ME);
        api.healthCheck.mockImplementation(async () => ({ ...HEALTH, ...(await server()) }));
        TestBed.configureTestingModule({ providers: [provideAppTesting(api)] });
        await TestBed.inject(SessionStore).load();
        // What the layout does before any screen
        await TestBed.inject(InstallersStore).load();
        await TestBed.inject(InstallersStore).watch();
        const screen = getScreen(TestBed.createComponent(SettingsPage));
        await screen.settle();

        return {
            ...screen,
            choose: async (select: number, option: string) => {
                screen.all('ll-select')[select].click();
                await screen.settle();
                screen.all('ll-option').find((one) => one.textContent!.includes(option))!.click();
                await screen.settle();
            },
        };
    };

    it('should let choose the language and how it looks', async () => {
        const { all, choose } = await render();

        expect(all('ll-select').map((one) => one.textContent!.trim())).toStrictEqual([
            expect.stringContaining('Español'),
            expect.stringContaining('Como el sistema'),
        ]);
        await choose(1, 'Oscuro');
        expect(TestBed.inject(LlTheme).mode()).toBe('dark');
        // It is the one that there is already: nothing to ask for
        await choose(0, 'Español');
        expect(all('ll-select')[0].textContent).toContain('Español');
    });

    it('should say what sharing is for, and let turn it off', async () => {
        const { all, text, settle } = await render();
        const sharing = TestBed.inject(SharingStore);

        expect(sharing.enabled()).toBe(true);
        expect(text()).toContain('dirección IP');
        all('ll-slide-toggle button')[0].click();
        await settle();
        expect(sharing.enabled()).toBe(false);
        expect(localStorage.getItem('surco-sharing')).toBe('off');

        sharing.able.set(false);
        await settle();
        expect(all('ll-slide-toggle')).toHaveLength(0);
        expect(text()).toContain('todo te llega del servidor');
    });

    describe('The versions', () => {
        const shown = (all: (query: string) => HTMLElement[]) => all('.versions dd').map((one) => one.textContent!.trim());
        afterEach(() => vi.unstubAllGlobals());

        it('should say the ones of the page and the server, and warn when they are not the same', async () => {
            const same = await render(async () => ({ version }));
            expect(shown(same.all)).toStrictEqual([version, version]);
            expect(same.all('ll-alert')).toHaveLength(0);
            TestBed.resetTestingModule();

            const other = await render(async () => ({ version: '9.0.0' }));
            expect(shown(other.all)).toStrictEqual([version, '9.0.0']);
            expect(other.text()).toContain('de otra versión que el servidor');
        });

        it('should say that the server does not answer', async () => {
            const { all } = await render(() => Promise.reject(new Error('Any')));

            expect(shown(all)).toStrictEqual([version, 'No responde']);
            expect(all('ll-alert')).toHaveLength(0);
        });

        it('should say the one of the app, also when it is too old to know it', async () => {
            vi.stubGlobal('isTauri', true);
            getVersion.mockResolvedValue('1.5.0');
            expect(shown((await render()).all)).toStrictEqual([version, '1.5.0']);
            TestBed.resetTestingModule();

            getVersion.mockRejectedValue('not allowed');
            expect(shown((await render()).all)[1]).toContain('Es antigua');
        });

        it('should let download the last app from the one that is old', async () => {
            const apk: Installer = {
                ...{ name: 'x', format: 'apk', system: 'android', size: 1, publishedAt: '' },
                ...{ version: '1.10.0', url: 'http://github/x.apk' },
            };
            vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (Linux; Android 16)');
            vi.stubGlobal('isTauri', true);
            getVersion.mockResolvedValue('1.9.0');
            const old = await render(undefined, [apk]);
            expect(old.text()).toContain('Hay una versión nueva de la aplicación: 1.10.0.');
            expect(old.text()).toContain('puede ser peligroso');
            // The app opens it in the browser, and can not open a tab
            const link = old.all<HTMLAnchorElement>('app-new-app a')[0];
            expect([link.href, link.target]).toStrictEqual(['http://github/x.apk', '']);
            TestBed.resetTestingModule();

            getVersion.mockResolvedValue('1.10.0');
            expect((await render(undefined, [apk])).all('app-new-app')).toHaveLength(0);
            vi.restoreAllMocks();
        });
    });
});
