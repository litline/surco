import { isApp, isLinuxApp, isPhoneApp } from './is-app.function';

describe('isApp', () => {
    const on = (userAgent: string, isTauri = true) => {
        vi.stubGlobal('isTauri', isTauri);
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(userAgent);

        return [isApp(), isPhoneApp(), isLinuxApp()];
    };
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('should know in which app the page is', () => {
        expect(on('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15')).toStrictEqual([true, false, true]);
        expect(on('Mozilla/5.0 (Linux; Android 16) AppleWebKit/537.36')).toStrictEqual([true, true, false]);
        expect(on('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toStrictEqual([true, false, false]);
    });

    it('should not take a browser for it', () => {
        expect(on('Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15', false)).toStrictEqual([false, false, false]);
    });
});
