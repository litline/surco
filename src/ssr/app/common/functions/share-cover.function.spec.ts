import { shareCover } from './share-cover.function';

describe('shareCover', () => {
    const names = () =>
        [...document.querySelectorAll<HTMLElement>('ll-cover')].map(({ style }) =>
            style.getPropertyValue('view-transition-name'),
        );

    beforeEach(() => {
        document.body.innerHTML = ['/albums/one', '/albums/two', '/albums/one']
            .map((path) => `<a ll-cover-tile href="${path}"><ll-cover></ll-cover></a>`)
            .join('');
    });
    afterEach(() => document.body.replaceChildren());

    it('should name only one, the one that was pressed', async () => {
        shareCover(document, '/albums/one', Promise.resolve());
        expect(names()).toStrictEqual(['app-cover', '', '']);
        await Promise.resolve();
        expect(names()).toStrictEqual(['', '', '']);

        document.querySelectorAll('a')[2].focus();
        shareCover(document, '/albums/one', Promise.reject(new Error('skipped')));
        expect(names()).toStrictEqual(['', '', 'app-cover']);
        await new Promise((resolve) => setTimeout(resolve));
        expect(names()).toStrictEqual(['', '', '']);
    });

    it('should do nothing without a cover that goes there', () => {
        shareCover(document, '/artists', Promise.resolve());
        expect(names()).toStrictEqual(['', '', '']);
    });
});
