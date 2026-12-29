import { ContainerModule } from 'inversify';

import { IStateService } from './interfaces/state.service.interface';
import { StateService } from './services/state.service';
import { StateTokens } from './state.tokens';

const stateModule = new ContainerModule(({ bind }) => {
    bind<IStateService>(StateTokens.IStateService).to(StateService).inSingletonScope();
});

export { IStateService, stateModule, StateTokens };
