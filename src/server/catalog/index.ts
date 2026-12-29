import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { CatalogTokens } from './catalog.tokens';
import { CatalogController } from './controllers/catalog.controller';
import { ViewsController } from './controllers/views.controller';
import {
    IAlbumService,
    IArtistNamesService,
    IArtistTagService,
    ICatalogService,
    ICheckService,
    IFileService,
    ISyncService,
    IViewService,
} from './interfaces/services.interface';
import { AlbumService } from './services/album.service';
import { ArtistNamesService } from './services/artist-names.service';
import { ArtistTagService } from './services/artist-tag.service';
import { CatalogService } from './services/catalog.service';
import { CheckService } from './services/check.service';
import { FileService } from './services/file.service';
import { SyncService } from './services/sync.service';
import { ViewService } from './services/view.service';

const catalogModule = new ContainerModule(({ bind }) => {
    bind<IAlbumService>(CatalogTokens.IAlbumService).to(AlbumService).inSingletonScope();
    bind<IArtistNamesService>(CatalogTokens.IArtistNamesService).to(ArtistNamesService).inSingletonScope();
    bind<IArtistTagService>(CatalogTokens.IArtistTagService).to(ArtistTagService).inSingletonScope();
    bind<ICatalogService>(CatalogTokens.ICatalogService).to(CatalogService).inSingletonScope();
    bind<ICheckService>(CatalogTokens.ICheckService).to(CheckService).inSingletonScope();
    bind<IFileService>(CatalogTokens.IFileService).to(FileService).inSingletonScope();
    bind<ISyncService>(CatalogTokens.ISyncService).to(SyncService).inSingletonScope();
    bind<IViewService>(CatalogTokens.IViewService).to(ViewService).inSingletonScope();
    bind<IHTTPController>(CatalogTokens.ICatalogController).to(CatalogController);
    bind<IHTTPController>(CatalogTokens.IViewsController).to(ViewsController);
});

export { catalogModule, CatalogTokens, IArtistTagService, ICheckService, ISyncService, IViewService };
