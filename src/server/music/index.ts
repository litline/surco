import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { AlbumsController } from './controllers/albums.controller';
import { CoversController } from './controllers/covers.controller';
import { IMusicService } from './interfaces/music.service.interface';
import { MusicTokens } from './music.tokens';
import { MusicService } from './services/music.service';

const musicModule = new ContainerModule(({ bind }) => {
    bind<IMusicService>(MusicTokens.IMusicService).to(MusicService).inSingletonScope();
    bind<IHTTPController>(MusicTokens.IAlbumsController).to(AlbumsController);
    bind<IHTTPController>(MusicTokens.ICoversController).to(CoversController);
});

export { musicModule, MusicTokens };
