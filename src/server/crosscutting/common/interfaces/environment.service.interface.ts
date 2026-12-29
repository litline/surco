export interface IEnvironmentService {
    /** Port the server listens on */
    readonly serverPort: string;
    /** URL the server reaches itself with while rendering (SSR) */
    readonly ssrUrl: string;
    /** URL users open in the browser */
    readonly publicUrl: string;
    /** Origins of other frontends that can call the API from the browser */
    readonly allowedOrigins: string[];
    /** Least important level that is written: info, warn or error. */
    readonly logLevel: string;
    /** `json` for whatever collects the logs, `text` for a terminal */
    readonly logFormat: string;
    readonly databaseUrl: string;
    /** Hydra */
    readonly oauthIssuerUrl: string;
    readonly oauthClientId: string;
    readonly oauthClientSecret: string;
    readonly ketoReadUrl: string;
    /** Object of the namespace `Application` with our permissions */
    readonly ketoApplication: string;
    /** URL of Bia in the browser: the account of the user */
    readonly authUrl?: string;
    /** API of Vitral, by the inner network */
    readonly vitralUrl: string;
    /** Account of Surco in Vitral: a client of Hydra, which is not of any person */
    readonly vitralClientId: string;
    readonly vitralClientSecret: string;
    /** Release that runs. Only the image has it */
    /** `owner/name` in GitHub: its releases have the installers of the app. Without it, none is offered */
    readonly installersRepository?: string;
    /**
     * Address, of mail or of a page, that MusicBrainz asks for to whoever asks it. Without it, nothing is asked outside
     */
    readonly metadataContact?: string;
    /** Where the metrics are read, apart from the web. Without it, nowhere */
    readonly metricsPort?: string;
    readonly appVersion?: string;
    /** Commit the image was built from */
    readonly appRevision?: string;
}
