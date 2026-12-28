import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AccessTokens, IAccessService } from '../../access';
import { AuthTokens, IGuard } from '../../auth';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IPeopleService } from '../interfaces/people.service.interface';
import { PeopleTokens } from '../people.tokens';

/** Who can do what. It is only read: it is changed in Bia, with the session of who does it */
@injectable()
export class AccessController implements IHTTPController {
    public readonly path = '/access';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'can'>,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'profiles'>,
        @inject(PeopleTokens.IPeopleService) private readonly peopleService: Pick<IPeopleService, 'all'>,
    ) {
        this.routes = [
            { method: EHTTPMethod.GET, action: this.get.bind(this), middlewares: { before: [guard.can('members')] } },
        ];
    }

    public async get(_request: Request, response: Response) {
        const [access, people] = await Promise.all([this.accessService.profiles(), this.peopleService.all()]);

        await new HTTPResponse({ ...access, people }, {}).reply(response);
    }
}
