export interface ISurcoApiClientOptions {
    /** Session cookie of the user, only when calling from a server. Browsers send it by themselves */
    cookie?: string;
    /** Instead of a session, from a program: it can only make drafts */
    key?: string;
}
