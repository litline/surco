import { TestBed } from '@angular/core/testing';

import { LlTheme } from '@litline/design/core';

import { ADA_ME, getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { SessionStore } from '@common/stores/session.store';

import { SharingStore } from '../sharing/sharing.store';

import { SettingsPage } from './settings';

describe('SettingsPage', () => {
    const render = async () => {
        const api = getApi();
        api.me.mockResolvedValue(ADA_ME);
        TestBed.configureTestingModule({ providers: [provideAppTesting(api)] });
        await TestBed.inject(SessionStore).load();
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
});
