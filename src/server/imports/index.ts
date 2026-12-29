import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { ImportsController } from './controllers/imports.controller';
import { ImportsTokens } from './imports.tokens';
import { IImportService } from './interfaces/import.service.interface';
import { ImportService } from './services/import.service';

const importsModule = new ContainerModule(({ bind }) => {
    bind<IImportService>(ImportsTokens.IImportService).to(ImportService).inSingletonScope();
    bind<IHTTPController>(ImportsTokens.IImportsController).to(ImportsController);
});

export { importsModule, ImportsTokens };
