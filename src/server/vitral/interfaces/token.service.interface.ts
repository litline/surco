/** What opens the API of Vitral to Surco */
export interface ITokenService {
    get(): Promise<string>;
    /** Vitral did not want it: the next one is asked again */
    forget(): void;
}
