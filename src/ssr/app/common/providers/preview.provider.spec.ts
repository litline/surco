import { DOCUMENT } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { APP_LANGUAGE } from '../i18n/language.provider';

import { providePreview } from './preview.provider';

describe('providePreview', () => {
    afterEach(() => {
        vi.unstubAllEnvs();
        document.head.querySelectorAll('meta[property], meta[name=description]').forEach((meta) => meta.remove());
    });

    it.each([
        ['es', 'es_ES', 'Surco: tu música, para los tuyos'],
        ['en', 'en_US', 'Surco: your music, for your people'],
    ])('should describe the link in %s, with complete addresses', async (language, locale, title) => {
        vi.stubEnv('PUBLIC_URL', 'https://surco.test');
        TestBed.configureTestingModule({
            providers: [provideAppTesting(), { provide: APP_LANGUAGE, useValue: language }, providePreview()],
        });
        const { head } = TestBed.inject(DOCUMENT);
        const content = (property: string) => head.querySelector<HTMLMetaElement>(`[property="${property}"]`)?.content;

        await vi.waitFor(() => expect(content('og:title')).toBe(title));
        expect(content('og:url')).toBe('https://surco.test/');
        expect(content('og:image')).toBe(`https://surco.test/social-${language}.png`);
        expect(content('og:locale')).toBe(locale);
        expect(head.querySelector<HTMLMetaElement>('[name=description]')?.content).toBe(content('og:description'));
    });
});
