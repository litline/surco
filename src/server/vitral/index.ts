import { ContainerModule } from 'inversify';

import { ITokenService } from './interfaces/token.service.interface';
import { IFileChange, IInventory, IRule, IVitralService } from './interfaces/vitral.service.interface';
import { TokenService } from './services/token.service';
import { VitralService } from './services/vitral.service';
import { VitralTokens } from './vitral.tokens';

const vitralModule = new ContainerModule(({ bind }) => {
    bind<ITokenService>(VitralTokens.ITokenService).to(TokenService).inSingletonScope();
    bind<IVitralService>(VitralTokens.IVitralService).to(VitralService).inSingletonScope();
});

export { IFileChange, IInventory, IRule, IVitralService, vitralModule, VitralTokens };
