import { ContainerModule } from 'inversify';

import { IHTTPController, IHTTPMiddleware } from '../crosscutting/http-server/interfaces';

import { AuthTokens } from './auth.tokens';
import { AuthController } from './controllers/auth.controller';
import { KeysController } from './controllers/keys.controller';
import { MeController } from './controllers/me.controller';
import { IAppLoginService, ICurrentSession, IGuard, IKeyService, IOAuthService, ISessionService } from './interfaces';
import { Audit } from './middlewares/audit.middleware';
import { Guard } from './middlewares/guard.middleware';
import { AppLoginService } from './services/app-login.service';
import { KeyService } from './services/key.service';
import { OAuthService } from './services/oauth.service';
import { SessionService } from './services/session.service';

const authModule = new ContainerModule(({ bind }) => {
    bind<IAppLoginService>(AuthTokens.IAppLoginService).to(AppLoginService).inSingletonScope();
    bind<IKeyService>(AuthTokens.IKeyService).to(KeyService).inSingletonScope();
    bind<IOAuthService>(AuthTokens.IOAuthService).to(OAuthService).inSingletonScope();
    bind<ISessionService>(AuthTokens.ISessionService).to(SessionService).inSingletonScope();
    bind<IGuard>(AuthTokens.IGuard).to(Guard).inSingletonScope();
    bind<IHTTPMiddleware>(AuthTokens.IAudit).to(Audit);
    bind<IHTTPController>(AuthTokens.IAuthController).to(AuthController);
    bind<IHTTPController>(AuthTokens.IKeysController).to(KeysController);
    bind<IHTTPController>(AuthTokens.IMeController).to(MeController);
});

export { authModule, AuthTokens, ICurrentSession, IGuard, ISessionService };
