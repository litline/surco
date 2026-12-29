import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { appFiles } from './app-files.function';

describe('appFiles', () => {
    let folder: string;

    beforeEach(() => {
        folder = mkdtempSync(join(tmpdir(), 'surco-app-'));
        mkdirSync(join(folder, 'media'));
        ['main.js', 'media/font.woff2', 'sw.js', 'social-es.png', 'install-phone-es.webp', 'index.csr.html'].forEach((path) =>
            writeFileSync(join(folder, path), path),
        );
    });
    afterEach(() => rmSync(folder, { recursive: true }));

    it('should have what the screens need', () => {
        expect(appFiles(folder)).toStrictEqual({
            version: expect.stringMatching(/^[0-9a-f]{16}$/),
            files: ['main.js', 'media/font.woff2'],
        });
    });

    it('should be another version when anything changes', () => {
        const { version } = appFiles(folder)!;

        expect(appFiles(folder)!.version).toBe(version);
        writeFileSync(join(folder, 'index.csr.html'), 'another');
        expect(appFiles(folder)!.version).not.toBe(version);
    });

    it('should have nothing in development, where they are not in the disk', () => {
        expect(appFiles(join(folder, 'other'))).toBeUndefined();
    });
});
