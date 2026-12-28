import { ContainerModule } from 'inversify';

import { IHTTPController } from '../crosscutting/http-server/interfaces';

import { AccessController } from './controllers/access.controller';
import { IPeopleService, IUser } from './interfaces/people.service.interface';
import { PeopleTokens } from './people.tokens';
import { PeopleService } from './services/people.service';

const peopleModule = new ContainerModule(({ bind }) => {
    bind<IPeopleService>(PeopleTokens.IPeopleService).to(PeopleService).inSingletonScope();
    bind<IHTTPController>(PeopleTokens.IAccessController).to(AccessController);
});

export { IPeopleService, IUser, peopleModule, PeopleTokens };
