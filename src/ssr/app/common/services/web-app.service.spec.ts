import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { getApi } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';

import { WebApp } from './web-app.service';

describe('WebApp', () => {
    const prompt = vi.fn(async () => {});
    const event = () => Object.assign(new Event('beforeinstallprompt'), { prompt });
    const begin = () => {
        TestBed.configureTestingModule({ providers: [provideAppTesting(getApi())] });
        const web = TestBed.inject(WebApp);
        web.start();

        return web;
    };

    afterEach(() => {
        vi.unstubAllGlobals();
        prompt.mockClear();
    });

    it('should install it with a button, once with each permission of the browser', async () => {
        const web = begin();
        expect(web.way()).toBeUndefined();

        window.dispatchEvent(event());
        expect(web.way()).toBe('button');
        await web.install();
        expect(prompt).toHaveBeenCalledTimes(1);
        expect(web.way()).toBeUndefined();

        // The answer was no
        window.dispatchEvent(event());
        expect(web.way()).toBe('button');
        window.dispatchEvent(new Event('appinstalled'));
        expect(web.installed()).toBe(true);
        expect(web.way()).toBeUndefined();
    });

    it('should take what the browser said before the code was here', () => {
        vi.stubGlobal('surcoInstall', event());

        expect(begin().way()).toBe('button');
    });

    it('should not offer it inside of itself, nor in the app', () => {
        vi.stubGlobal('matchMedia', () => ({ matches: true }));
        vi.stubGlobal('surcoInstall', event());
        expect(begin().way()).toBeUndefined();
        TestBed.resetTestingModule();

        vi.unstubAllGlobals();
        vi.stubGlobal('isTauri', true);
        vi.stubGlobal('surcoInstall', event());
        expect(begin().way()).toBeUndefined();
    });

    it('should go to what is opened from outside without opening the page again', () => {
        const queue = { setConsumer: vi.fn<(consumer: (launch: { targetURL?: string }) => void) => void>() };
        vi.stubGlobal('launchQueue', queue);
        begin();
        const go = vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
        const [open] = queue.setConsumer.mock.calls[0];

        open({ targetURL: `${location.origin}/search?q=mar` });
        open({});
        expect(go.mock.calls).toStrictEqual([['/search?q=mar']]);
    });
});
