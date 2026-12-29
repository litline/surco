import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { TasteController } from './controllers/taste.controller';
import { IExploreService, ITasteService } from './interfaces/taste.service.interface';
import { ExploreService } from './services/explore.service';
import { TasteService } from './services/taste.service';
import { TasteTokens } from './taste.tokens';

const tasteModule = new ContainerModule(({ bind }) => {
    bind<ITasteService>(TasteTokens.ITasteService).to(TasteService).inSingletonScope();
    bind<IExploreService>(TasteTokens.IExploreService).to(ExploreService).inSingletonScope();
    bind<IHTTPController>(TasteTokens.ITasteController).to(TasteController);
});

export { tasteModule, TasteTokens };
