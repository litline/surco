/**
 * Builds the order that uploads without a screen, in `dist/cli/surco.mjs`. It uses `node-datachannel`, that has a binary
 * for each system, so it runs from this folder.
 */
import { build } from 'esbuild';

await build({
    entryPoints: ['src/cli/main.ts'],
    outfile: 'dist/cli/surco.mjs',
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node24',
    packages: 'external',
    logLevel: 'warning',
});
