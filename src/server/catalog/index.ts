import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { CatalogTokens } from './catalog.tokens';
import { CatalogController } from './controllers/catalog.controller';
import {
    IAlbumService,
    ICatalogService,
    ICheckService,
    IFileService,
    ISyncService,
} from './interfaces/services.interface';
import { AlbumService } from './services/album.service';
import { CatalogService } from './services/catalog.service';
import { CheckService } from './services/check.service';
import { FileService } from './services/file.service';
import { SyncService } from './services/sync.service';

const catalogModule = new ContainerModule(({ bind }) => {
    bind<IAlbumService>(CatalogTokens.IAlbumService).to(AlbumService).inSingletonScope();
    bind<ICatalogService>(CatalogTokens.ICatalogService).to(CatalogService).inSingletonScope();
    bind<ICheckService>(CatalogTokens.ICheckService).to(CheckService).inSingletonScope();
    bind<IFileService>(CatalogTokens.IFileService).to(FileService).inSingletonScope();
    bind<ISyncService>(CatalogTokens.ISyncService).to(SyncService).inSingletonScope();
    bind<IHTTPController>(CatalogTokens.ICatalogController).to(CatalogController);
});

export { catalogModule, CatalogTokens, ICheckService, ISyncService };
