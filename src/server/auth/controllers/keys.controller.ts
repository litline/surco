import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import {
    CreatedHTTPResponse,
    HTTPResponse,
    NoContentHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { AuthTokens } from '../auth.tokens';
import { currentUser } from '../functions/current-user.function';
import { IGuard, IKeyService } from '../interfaces';

const CREATE = {
    type: 'object',
    properties: { name: { type: 'string', minLength: 1, maxLength: 100, pattern: '\\S' } },
    required: ['name'],
    additionalProperties: false,
};

/** Each one only sees and deletes its own keys */
@injectable()
export class KeysController implements IHTTPController {
    public readonly path = '/keys';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'can'>,
        @inject(AuthTokens.IKeyService) private readonly keyService: Pick<IKeyService, 'all' | 'create' | 'delete'>,
    ) {
        this.middlewares = { before: [guard.can('uploads:manage')] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.all.bind(this) },
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                middlewares: { before: [new ValidateBody(CREATE)] },
            },
            {
                method: EHTTPMethod.DELETE,
                path: '/:id',
                action: this.delete.bind(this),
                middlewares: { before: [new ValidateParams(ID_PARAMS)] },
            },
        ];
    }

    public async all(_request: Request, response: Response) {
        await new HTTPResponse(await this.keyService.all(currentUser(response).id), {}).reply(response);
    }

    public async create({ body }: Request, response: Response) {
        // It is the only time that it is written
        response.setHeader('cache-control', 'no-store');
        await new CreatedHTTPResponse(await this.keyService.create(currentUser(response).id, body.name)).reply(response);
    }

    public async delete({ params }: Request, response: Response) {
        await this.keyService.delete(currentUser(response).id, String(params['id']));
        await new NoContentHTTPResponse().reply(response);
    }
}
