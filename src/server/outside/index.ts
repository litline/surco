import { ContainerModule } from 'inversify';

import { IOutsideService, ISourcesService } from './interfaces/outside.service.interface';
import { OutsideTokens } from './outside.tokens';
import { OutsideService } from './services/outside.service';
import { SourcesService } from './services/sources.service';

const outsideModule = new ContainerModule(({ bind }) => {
    bind<IOutsideService>(OutsideTokens.IOutsideService).to(OutsideService).inSingletonScope();
    bind<ISourcesService>(OutsideTokens.ISourcesService).to(SourcesService).inSingletonScope();
});

export { IOutsideService, outsideModule, OutsideTokens };
