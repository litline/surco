import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { AlbumsController } from './controllers/albums.controller';
import { CoversController } from './controllers/covers.controller';
import { MusicController } from './controllers/music.controller';
import {
    IArtistService,
    IHabitService,
    IListenService,
    IMemoryService,
    IMusicService,
    ISongService,
} from './interfaces/music.service.interface';
import { MusicTokens } from './music.tokens';
import { ArtistService } from './services/artist.service';
import { HabitService } from './services/habit.service';
import { ListenService } from './services/listen.service';
import { MemoryService } from './services/memory.service';
import { MusicService } from './services/music.service';
import { SongService } from './services/song.service';

const musicModule = new ContainerModule(({ bind }) => {
    bind<IArtistService>(MusicTokens.IArtistService).to(ArtistService).inSingletonScope();
    bind<IHabitService>(MusicTokens.IHabitService).to(HabitService).inSingletonScope();
    bind<IListenService>(MusicTokens.IListenService).to(ListenService).inSingletonScope();
    bind<IMemoryService>(MusicTokens.IMemoryService).to(MemoryService).inSingletonScope();
    bind<IMusicService>(MusicTokens.IMusicService).to(MusicService).inSingletonScope();
    bind<ISongService>(MusicTokens.ISongService).to(SongService).inSingletonScope();
    bind<IHTTPController>(MusicTokens.IAlbumsController).to(AlbumsController);
    bind<IHTTPController>(MusicTokens.ICoversController).to(CoversController);
    bind<IHTTPController>(MusicTokens.IMusicController).to(MusicController);
});

export { IMemoryService, musicModule, MusicTokens };
