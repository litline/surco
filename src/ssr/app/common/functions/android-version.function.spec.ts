import { androidVersion } from './android-version.function';

describe('androidVersion', () => {
    const of = (userAgent: string, platformVersion?: string | Error) =>
        androidVersion({
            userAgent,
            ...(platformVersion !== undefined && {
                userAgentData: {
                    getHighEntropyValues: async () => {
                        if (platformVersion instanceof Error) {
                            throw platformVersion;
                        }

                        return { platformVersion };
                    },
                },
            }),
        } as unknown as Navigator);
    const CHROME = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/143.0.0.0 Mobile Safari/537.36';

    it('should ask Chrome, which writes the same one for all of them', async () => {
        expect(await of(CHROME, '13.0.0')).toBe(13);
        expect(await of(CHROME)).toBeUndefined();
        expect(await of(CHROME, '')).toBeUndefined();
        expect(await of(CHROME, new Error('no'))).toBeUndefined();
    });

    it('should read the one of the browsers that say it', async () => {
        expect(await of('Mozilla/5.0 (Android 12; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0')).toBe(12);
        expect(await of('Mozilla/5.0 (Linux; Android 8.1.0; Pixel) Chrome/90')).toBe(8);
        expect(await of('Mozilla/5.0 (X11; Linux x86_64)')).toBeUndefined();
    });
});
