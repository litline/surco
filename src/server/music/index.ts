import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { AlbumsController } from './controllers/albums.controller';
import { CoversController } from './controllers/covers.controller';
import { MusicController } from './controllers/music.controller';
import { IArtistService, IListenService, IMusicService, ISongService } from './interfaces/music.service.interface';
import { MusicTokens } from './music.tokens';
import { ArtistService } from './services/artist.service';
import { ListenService } from './services/listen.service';
import { MusicService } from './services/music.service';
import { SongService } from './services/song.service';

const musicModule = new ContainerModule(({ bind }) => {
    bind<IArtistService>(MusicTokens.IArtistService).to(ArtistService).inSingletonScope();
    bind<IListenService>(MusicTokens.IListenService).to(ListenService).inSingletonScope();
    bind<IMusicService>(MusicTokens.IMusicService).to(MusicService).inSingletonScope();
    bind<ISongService>(MusicTokens.ISongService).to(SongService).inSingletonScope();
    bind<IHTTPController>(MusicTokens.IAlbumsController).to(AlbumsController);
    bind<IHTTPController>(MusicTokens.ICoversController).to(CoversController);
    bind<IHTTPController>(MusicTokens.IMusicController).to(MusicController);
});

export { musicModule, MusicTokens };
