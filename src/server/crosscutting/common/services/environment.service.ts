import { injectable } from 'inversify';

import { IEnvironmentService } from '../interfaces/environment.service.interface';

/** Values separated by commas */
const list = (value: string) =>
    value
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean);

@injectable()
export class EnvironmentService implements IEnvironmentService {
    public readonly serverPort;
    public readonly ssrUrl;
    public readonly publicUrl;
    public readonly allowedOrigins;
    public readonly logLevel;
    public readonly logFormat;
    public readonly databaseUrl;
    public readonly oauthIssuerUrl;
    public readonly oauthClientId;
    public readonly oauthClientSecret;
    public readonly ketoReadUrl;
    public readonly ketoApplication;
    public readonly authUrl;
    public readonly vitralUrl;
    public readonly vitralClientId;
    public readonly vitralClientSecret;
    public readonly installersRepository;
    public readonly metadataContact;
    public readonly metricsPort;
    public readonly appVersion;
    public readonly appRevision;

    constructor() {
        this.serverPort = process.env['SERVER_PORT'] || '4500';
        this.ssrUrl = `${process.env['SSR_URL'] || 'http://localhost'}:${this.serverPort}`;
        this.publicUrl = process.env['PUBLIC_URL'] || 'http://localhost:4500';
        this.allowedOrigins = list(process.env['ALLOWED_ORIGINS'] || '');
        this.logLevel = (process.env['LOG_LEVEL'] || 'info').toLowerCase();
        this.logFormat = (process.env['LOG_FORMAT'] || 'json').toLowerCase();
        this.databaseUrl = process.env['DATABASE_URL'] || 'postgres://surco:surco@localhost:5434/surco';
        this.oauthIssuerUrl = process.env['OAUTH_ISSUER_URL'] || 'http://localhost:4444/';
        this.oauthClientId = process.env['OAUTH_CLIENT_ID'] || 'surco';
        this.oauthClientSecret = process.env['OAUTH_CLIENT_SECRET'] || '';
        this.ketoReadUrl = process.env['KETO_READ_URL'] || 'http://localhost:4466';
        this.ketoApplication = process.env['KETO_APPLICATION'] || 'surco';
        this.authUrl = process.env['AUTH_URL'] || undefined;
        this.vitralUrl = process.env['VITRAL_URL'] || 'http://localhost:4300';
        this.vitralClientId = process.env['VITRAL_CLIENT_ID'] || 'surco-vitral';
        this.vitralClientSecret = process.env['VITRAL_CLIENT_SECRET'] || '';
        this.installersRepository = process.env['INSTALLERS_REPOSITORY'] || undefined;
        this.metadataContact = process.env['METADATA_CONTACT'] || undefined;
        this.metricsPort = process.env['METRICS_PORT'] || undefined;
        this.appVersion = process.env['APP_VERSION'] || undefined;
        this.appRevision = process.env['APP_REVISION'] || undefined;
    }
}
