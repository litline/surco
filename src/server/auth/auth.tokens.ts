export const AuthTokens = {
    IAudit: Symbol.for('IAudit'),
    IAppLoginService: Symbol.for('IAppLoginService'),
    IAuthController: Symbol.for('IAuthController'),
    IGuard: Symbol.for('IGuard'),
    IKeyService: Symbol.for('IKeyService'),
    IKeysController: Symbol.for('IKeysController'),
    IMeController: Symbol.for('IMeController'),
    IOAuthService: Symbol.for('IOAuthService'),
    ISessionService: Symbol.for('ISessionService'),
} as const;
