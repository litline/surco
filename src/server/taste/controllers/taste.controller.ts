import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IExploreService } from '../interfaces/taste.service.interface';
import { TasteTokens } from '../taste.tokens';

/** What is proposed to each person */
@injectable()
export class TasteController implements IHTTPController {
    public readonly path = '/';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'use'>,
        @inject(TasteTokens.IExploreService) explore: IExploreService,
    ) {
        this.routes = [
            {
                method: EHTTPMethod.GET,
                path: '/explore',
                action: async (_request, response: Response) =>
                    new HTTPResponse(await explore.explore(currentUser(response).id), {}).reply(response),
                middlewares: { before: [guard.use] },
            },
            {
                method: EHTTPMethod.GET,
                path: '/songs/:id/similar',
                action: async ({ params }: Request, response: Response) =>
                    new HTTPResponse(await explore.similar(String(params['id'])), {}).reply(response),
                middlewares: { before: [guard.use, new ValidateParams(ID_PARAMS)] },
            },
        ];
    }
}
