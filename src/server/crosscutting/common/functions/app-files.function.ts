import { createHash } from 'node:crypto';
import { existsSync, globSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Not needed to open Surco: what other sites show of a link, what is seen when installing it, the licenses, what the
 * worker asks for apart, and the relay, which is big and only for the networks that need it
 */
const APART = /^(sw\.js|relay\.wasm|social-.*|install-.*|.*\.txt|index\.csr\.html)$/;

/** Files of the screens, and a version that changes with any of them. `sw.js` keeps them, to open without network */
export function appFiles(folder: string) {
    if (!existsSync(folder)) {
        return undefined;
    }

    const hash = createHash('sha256');
    const all = globSync('**/*', { cwd: folder })
        .filter((path) => statSync(join(folder, path)).isFile())
        .sort();

    all.forEach((path) => hash.update(path).update(readFileSync(join(folder, path))));

    return { version: hash.digest('hex').slice(0, 16), files: all.filter((path) => !APART.test(path)) };
}
