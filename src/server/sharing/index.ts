import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { SharingController } from './controllers/sharing.controller';
import { IDeviceService, ISharingService } from './interfaces/sharing.service.interface';
import { DeviceService } from './services/device.service';
import { SharingService } from './services/sharing.service';
import { SharingTokens } from './sharing.tokens';

const sharingModule = new ContainerModule(({ bind }) => {
    bind<IDeviceService>(SharingTokens.IDeviceService).to(DeviceService).inSingletonScope();
    bind<ISharingService>(SharingTokens.ISharingService).to(SharingService).inSingletonScope();
    bind<IHTTPController>(SharingTokens.ISharingController).to(SharingController);
});

export { IDeviceService, ISharingService, sharingModule, SharingTokens };
