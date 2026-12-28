import { inject, injectable } from 'inversify';
import * as oauth from 'openid-client';

import { CommonTokens, IEnvironmentService } from '../../crosscutting/common';

import { ITokenService } from '../interfaces/token.service.interface';

/** Vitral only takes the ones that say that they are for it */
const AUDIENCE = 'vitral';
/** Before it ends, in ms: the call it is asked for still has to arrive */
const MARGIN = 60_000;

/** Token of the account that Surco has in Hydra (`client_credentials`). One for everything, until it ends */
@injectable()
export class TokenService implements ITokenService {
    private configuration?: Promise<oauth.Configuration>;
    private token?: Promise<string>;
    /** When it is time to ask for another one */
    private until = 0;

    constructor(
        @inject(CommonTokens.IEnvironmentService)
        private readonly environment: Pick<
            IEnvironmentService,
            'oauthIssuerUrl' | 'vitralClientId' | 'vitralClientSecret'
        >,
    ) {}

    /** Several calls at once wait for the same one */
    public get() {
        if (!this.token || this.until <= Date.now()) {
            this.until = Infinity;
            this.token = this.ask().catch((error) => {
                this.forget();
                throw error;
            });
        }

        return this.token;
    }

    public forget() {
        this.token = undefined;
    }

    private async ask() {
        const { access_token, expires_in = 0 } = await oauth.clientCredentialsGrant(await this.discover(), {
            audience: AUDIENCE,
        });

        this.until = Date.now() + expires_in * 1000 - MARGIN;

        return access_token;
    }

    /** Asked once. If it fails, the next one tries again */
    private discover() {
        const { oauthIssuerUrl, vitralClientId, vitralClientSecret } = this.environment;
        const issuer = new URL(oauthIssuerUrl);

        this.configuration ??= oauth
            .discovery(issuer, vitralClientId, undefined, oauth.ClientSecretBasic(vitralClientSecret), {
                // Only the one of this machine, to develop
                execute: issuer.hostname === 'localhost' ? [oauth.allowInsecureRequests] : [],
            })
            .catch((error) => {
                this.configuration = undefined;
                throw error;
            });

        return this.configuration;
    }
}
