import { existsSync, readFileSync } from 'node:fs';

const [es, en] = ['surco', 'surco-en'].map((name) => JSON.parse(readFileSync(`public/${name}.webmanifest`, 'utf8')));

/** What a browser reads to install Surco. One for each language */
describe('The manifests', () => {
    const files = ({ icons, shortcuts, screenshots }) =>
        [...icons, ...shortcuts.flatMap((one) => one.icons), ...screenshots].map(({ src }) => src);

    it('should only name files that there are', () => {
        expect([...files(es), ...files(en)].filter((file) => !existsSync(`public/${file}`))).toStrictEqual([]);
    });

    it('should be the same application, with other words', () => {
        const same = ({ lang, description, screenshots, shortcuts, ...rest }) => ({
            ...rest,
            shortcuts: shortcuts.map(({ url, icons }) => ({ url, icons })),
        });

        expect(same(en)).toStrictEqual(same(es));
        expect([es.lang, en.lang]).toStrictEqual(['es', 'en']);
    });
});
