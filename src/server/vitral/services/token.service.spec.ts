import * as oauth from 'openid-client';

import { TokenService } from './token.service';

vi.mock('openid-client', () => ({
    allowInsecureRequests: 'insecure',
    ClientSecretBasic: vi.fn(),
    clientCredentialsGrant: vi.fn(),
    discovery: vi.fn(),
}));

describe('TokenService', () => {
    const getService = (oauthIssuerUrl = 'http://localhost:4444') =>
        new TokenService({ oauthIssuerUrl, vitralClientId: 'surco-vitral', vitralClientSecret: 'secret' });

    beforeEach(() => {
        let count = 0;
        vi.useFakeTimers();
        vi.mocked(oauth.discovery).mockResolvedValue('configuration' as never);
        vi.mocked(oauth.clientCredentialsGrant).mockImplementation(
            async () => ({ access_token: `token ${++count}`, expires_in: 3600 }) as never,
        );
    });
    afterEach(() => {
        vi.useRealTimers();
    });

    it('should ask for one for Vitral, and use it until it is about to end', async () => {
        const service = getService();

        await expect(Promise.all([service.get(), service.get()])).resolves.toStrictEqual(['token 1', 'token 1']);
        expect(oauth.clientCredentialsGrant).toHaveBeenCalledWith('configuration', { audience: 'vitral' });
        vi.advanceTimersByTime(58 * 60_000);
        await expect(service.get()).resolves.toBe('token 1');
        vi.advanceTimersByTime(60_000);
        await expect(service.get()).resolves.toBe('token 2');
        service.forget();
        await expect(service.get()).resolves.toBe('token 3');
        expect(oauth.discovery).toHaveBeenCalledOnce();
    });

    it('should try again after a failure', async () => {
        const service = getService('https://auth.example.com');
        vi.mocked(oauth.discovery).mockRejectedValueOnce(new Error('down'));

        await expect(service.get()).rejects.toThrow('down');
        await expect(service.get()).resolves.toBe('token 1');
        // Never without encryption outside of this machine
        expect(vi.mocked(oauth.discovery).mock.calls[0][4]).toStrictEqual({ execute: [] });
    });
});
