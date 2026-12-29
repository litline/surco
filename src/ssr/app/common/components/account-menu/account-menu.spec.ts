import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { Installer } from '@package';

import { WebApp } from '../../services/web-app.service';
import { InstallersStore } from '../../stores/installers.store';
import { SessionStore } from '../../stores/session.store';

import { AccountMenu } from './account-menu';

describe('AccountMenu', () => {
    const api = getApi();

    const open = async (me = ADA_ME) => {
        api.me.mockResolvedValue(me);
        TestBed.configureTestingModule({ providers: provideAppTesting(api) });
        await TestBed.inject(SessionStore).load();
        const fixture = TestBed.createComponent(AccountMenu);
        await fixture.whenStable();
        const element = fixture.nativeElement as HTMLElement;
        element.querySelector('button')!.click();
        await fixture.whenStable();

        return { element, menu: document.querySelector<HTMLElement>('ll-menu')! };
    };

    it('should lead to the account', async () => {
        const { menu } = await open({ ...ADA_ME, authUrl: 'https://auth.example.com' });

        expect(menu.textContent).toContain(ADA_ME.name);
        expect(menu.querySelector('a[href="https://auth.example.com"]')).not.toBeNull();
    });

    it('should close the session with a form', async () => {
        const { element, menu } = await open();
        const form = element.querySelector('form')!;
        const submit = vi.spyOn(form, 'submit').mockReturnValue();
        [...menu.querySelectorAll('button')].find((button) => button.textContent!.includes('Cerrar sesión'))!.click();

        await vi.waitFor(() => expect(submit).toHaveBeenCalled());
        expect(form.getAttribute('action')).toBe('/auth/logout');
        expect(form.method).toBe('post');
    });

    it('should offer the app, unless it is installed and there is nothing better for this device', async () => {
        const one = { name: 'x', version: '1.0.0', size: 1, publishedAt: '', url: 'http://github/x' } as const;
        const shown = async (installed: boolean, ...installers: Installer[]) => {
            TestBed.resetTestingModule();
            document.body.replaceChildren();
            vi.stubGlobal('matchMedia', () => ({ matches: installed, addEventListener: () => {} }));
            api.installers.mockResolvedValue(installers);
            const { menu } = await open();
            await TestBed.inject(InstallersStore).load();
            TestBed.inject(WebApp).start();
            await vi.waitFor(() => expect(TestBed.inject(WebApp).installed()).toBe(installed));
            await new Promise((resolve) => setTimeout(resolve));

            return menu.textContent!.includes('Instalar la aplicación');
        };
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (X11; Linux x86_64)');

        expect(await shown(false, { ...one, system: 'windows', format: 'exe' })).toBe(true);
        expect(await shown(true, { ...one, system: 'windows', format: 'exe' })).toBe(false);
        expect(await shown(true, { ...one, system: 'linux', format: 'deb' })).toBe(true);
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });
});
