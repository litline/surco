import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Sharing } from '@package';

import { SharingPanel } from './sharing-panel';

describe('SharingPanel', () => {
    const none = { direct: 0, relayed: 0, shared: 0, tries: 0, reached: 0 };
    const render = async (days: Sharing['days']) => {
        TestBed.configureTestingModule({ providers: [provideAppTesting()] });
        const fixture = TestBed.createComponent(SharingPanel);
        fixture.componentRef.setInput('sharing', { now: { devices: 4, people: 3, songs: 80 }, songs: 100, days });
        const screen = getScreen(fixture);
        await screen.settle();

        return screen;
    };

    it('should say how much the devices give each other', async () => {
        const { all, text, settle } = await render([
            { day: '2026-12-26', ...none },
            { day: '2026-12-27', ...none, direct: 300_000_000 },
            { day: '2026-12-28', direct: 50_000_000, relayed: 50_000_000, shared: 600_000_000, tries: 9, reached: 7 },
        ]);

        expect(all('.number__value').map((one) => one.textContent!.replace(/\s/g, ' '))).toStrictEqual([
            ...['60 %', '600 MB', '5 %', '4'],
        ]);
        expect(text()).toContain('80 de 100 canciones');
        expect(text()).toContain('9 veces');
        expect(all('.column').map((one) => one.children.length)).toStrictEqual([0, 1, 3]);
        expect(all('tbody tr')).toHaveLength(3);

        const [columns] = all('.columns');
        const press = async (key: string) => {
            columns.dispatchEvent(new KeyboardEvent('keydown', { key }));
            await settle();
        };
        await press('ArrowLeft');
        expect(all('.tip')[0].textContent).toContain('28 dic 2026');
        await press('ArrowLeft');
        expect(all('.tip')[0].textContent).toContain('27 dic 2026');
        await press('ArrowRight');
        await press('ArrowRight');
        expect(all('.tip')[0].textContent).toContain('28 dic 2026');
        await press('Escape');
        expect(all('.tip')).toHaveLength(0);
    });

    it('should say when nobody has listened yet', async () => {
        const { all, text } = await render([{ day: '2026-12-28', ...none }]);

        expect(text()).toContain('Aún no hay nada que contar');
        expect(all('.chart')).toHaveLength(0);
    });
});
