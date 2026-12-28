import { EnvironmentService } from './environment.service';

describe('EnvironmentService', () => {
    describe('EnvironmentService instance', () => {
        beforeEach(() => {
            // Clean on every test
            process.env = {};
        });
        it('should instance', () => {
            const instance = new EnvironmentService();

            expect(instance).instanceOf(EnvironmentService);
        });

        it('should set default value for server port', () => {
            const instance = new EnvironmentService();

            expect(instance.serverPort).toBe('4500');
        });

        it('should set value for server port', () => {
            process.env['SERVER_PORT'] = '4600';
            const instance = new EnvironmentService();

            expect(instance.serverPort).toBe('4600');
        });

        it('should set default value for ssr url', () => {
            const instance = new EnvironmentService();

            expect(instance.ssrUrl).toBe('http://localhost:4500');
        });

        it('should set default value for ssr url mixed with defined port', () => {
            process.env['SERVER_PORT'] = '4600';
            const instance = new EnvironmentService();

            expect(instance.ssrUrl).toBe('http://localhost:4600');
        });

        it('should set value for ssr url mixed with defined port', () => {
            process.env['SSR_URL'] = 'https://surco';
            process.env['SERVER_PORT'] = '4600';
            const instance = new EnvironmentService();

            expect(instance.ssrUrl).toBe('https://surco:4600');
        });

        it.each([
            ['publicUrl', 'http://localhost:4500'],
            ['logLevel', 'info'],
            ['logFormat', 'json'],
        ] as const)('should set default value for %s', (key, expected) => {
            const instance = new EnvironmentService();

            expect(instance[key]).toBe(expected);
        });

        it.each([
            ['PUBLIC_URL', 'publicUrl'],
            ['LOG_LEVEL', 'logLevel'],
            ['LOG_FORMAT', 'logFormat'],
            ['VITRAL_URL', 'vitralUrl'],
            ['VITRAL_CLIENT_ID', 'vitralClientId'],
            ['VITRAL_CLIENT_SECRET', 'vitralClientSecret'],
            ['APP_VERSION', 'appVersion'],
            ['APP_REVISION', 'appRevision'],
        ] as const)('should read %s', (variable, key) => {
            process.env[variable] = 'https://value';
            const instance = new EnvironmentService();

            expect(instance[key]).toBe('https://value');
        });

        it('should not allow other origins by default', () => {
            expect(new EnvironmentService().allowedOrigins).toStrictEqual([]);
        });

        it('should read the list of allowed origins', () => {
            process.env['ALLOWED_ORIGINS'] = 'https://a.dev, https://b.dev';

            expect(new EnvironmentService().allowedOrigins).toStrictEqual(['https://a.dev', 'https://b.dev']);
        });
    });
});
