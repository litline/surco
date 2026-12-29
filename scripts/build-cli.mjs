/**
 * Builds the orders that need no screen, in `dist/cli/surco.mjs`. Only `node-datachannel` is left out, because it has a
 * binary for each system: it runs from this folder, or where that one is installed (Dockerfile.work).
 */
import { build } from 'esbuild';

await build({
    entryPoints: ['src/cli/main.ts'],
    outfile: 'dist/cli/surco.mjs',
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'node24',
    external: ['node-datachannel'],
    logLevel: 'warning',
});
