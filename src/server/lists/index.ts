import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { ListsController } from './controllers/lists.controller';
import { IListService } from './interfaces/list.service.interface';
import { ListsTokens } from './lists.tokens';
import { ListService } from './services/list.service';

const listsModule = new ContainerModule(({ bind }) => {
    bind<IListService>(ListsTokens.IListService).to(ListService).inSingletonScope();
    bind<IHTTPController>(ListsTokens.IListsController).to(ListsController);
});

export { listsModule, ListsTokens };
