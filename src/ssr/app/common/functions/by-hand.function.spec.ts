import { byHand } from './by-hand.function';

describe('byHand', () => {
    const of = (userAgent: string, maxTouchPoints = 0) => byHand({ userAgent, maxTouchPoints } as Navigator);
    const MAC = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)';

    it('should know the menu of each one', () => {
        expect(of('Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) Version/26.0 Mobile Safari/604.1', 5)).toBe('iphone');
        expect(of(`${MAC} Version/26.0 Safari/605.1.15`)).toBe('mac');
        expect(of('Mozilla/5.0 (Android 12; Mobile; rv:146.0) Gecko/146.0 Firefox/146.0', 5)).toBe('menu');
    });

    it('should not take an iPad for the Mac that it says to be', () => {
        expect(of(`${MAC} Version/26.0 Safari/605.1.15`, 5)).toBe('iphone');
    });

    it('should say nothing where it can not be done', () => {
        expect(of(`${MAC} Version/16.6 Safari/605.1.15`)).toBeUndefined();
        expect(of('Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:146.0) Gecko/20100101 Firefox/146.0')).toBeUndefined();
        expect(of('Mozilla/5.0 (X11; Linux x86_64) Chrome/143.0.0.0 Safari/537.36')).toBeUndefined();
    });
});
