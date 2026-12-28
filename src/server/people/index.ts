import { ContainerModule } from 'inversify';

import { IPeopleService, IUser } from './interfaces/people.service.interface';
import { PeopleTokens } from './people.tokens';
import { PeopleService } from './services/people.service';

const peopleModule = new ContainerModule(({ bind }) => {
    bind<IPeopleService>(PeopleTokens.IPeopleService).to(PeopleService).inSingletonScope();
});

export { IPeopleService, IUser, peopleModule, PeopleTokens };
