import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

// Tests of the server and the client of the API. The Angular ones run with `ng test` (angular.json)
export default defineConfig({
    resolve: {
        alias: {
            '@mocks': fileURLToPath(new URL('./mocks', import.meta.url)),
        },
    },
    test: {
        globals: true,
        environment: 'node',
        include: ['src/{cli,music,package,server}/**/*.spec.ts', 'scripts/**/*.spec.mjs'],
        mockReset: true,
        // Each file with a database starts a PostgreSQL of its own
        hookTimeout: 60_000,
        // With the machine busy, the longest ones come close to the 5 seconds of Vitest
        testTimeout: 30_000,
        coverage: {
            reportsDirectory: 'coverage/server',
            thresholds: {
                lines: 80,
                functions: 80,
                branches: 80,
                statements: 80,
            },
            provider: 'v8',
            reporter: ['text', 'html', 'cobertura', 'clover'],
            include: ['src/{cli,music,package,server}/**/*.ts'],
            exclude: [
                '**/*.spec.ts',
                '**/*.interface.ts',
                '**/*.enum.ts',
                '**/*.type.ts',
                '**/*.tokens.ts',
                '**/*.json',
                '**/index.ts',
                '**/*main.server.ts',
                '**/*server.ts',
                // They only put pieces together
                '**/main.ts',
                '**/start-background.function.ts',
            ],
        },
    },
});
