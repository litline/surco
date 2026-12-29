import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import {
    CreatedHTTPResponse,
    HTTPResponse,
    NoContentHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IMPORT_CREATE, IMPORT_UPDATE } from '../consts/schemas.const';
import { ImportsTokens } from '../imports.tokens';
import { IImportService } from '../interfaces/import.service.interface';

/** The line is of everybody who brings music. With a key, only `next` and `PATCH` (`key-routes.const.ts`) */
@injectable()
export class ImportsController implements IHTTPController {
    public readonly path = '/imports';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'can'>,
        @inject(ImportsTokens.IImportService) private readonly importService: IImportService,
    ) {
        const { GET, POST, PATCH, DELETE } = EHTTPMethod;
        const withId = new ValidateParams(ID_PARAMS);

        // Its end is a draft, as in `/uploads`: both permissions are needed
        this.middlewares = { before: [guard.can('catalog:manage'), guard.can('uploads:manage')] };
        this.routes = [
            { method: GET, action: this.all.bind(this) },
            { method: POST, action: this.add.bind(this), middlewares: { before: [new ValidateBody(IMPORT_CREATE)] } },
            { method: POST, path: '/next', action: this.next.bind(this) },
            {
                method: PATCH,
                path: '/:id',
                action: this.update.bind(this),
                middlewares: { before: [withId, new ValidateBody(IMPORT_UPDATE)] },
            },
            { method: DELETE, path: '/:id', action: this.delete.bind(this), middlewares: { before: [withId] } },
            { method: POST, path: '/:id/retry', action: this.retry.bind(this), middlewares: { before: [withId] } },
        ];
    }

    public async all(_request: Request, response: Response) {
        await new HTTPResponse(await this.importService.all(), {}).reply(response);
    }

    public async add({ body }: Request, response: Response) {
        const added = await this.importService.add(currentUser(response).id, body.urls);

        await new CreatedHTTPResponse({ added }).reply(response);
    }

    public async next(_request: Request, response: Response) {
        await new HTTPResponse({ import: await this.importService.next() }, {}).reply(response);
    }

    public async update({ params, body }: Request, response: Response) {
        await this.importService.update(currentUser(response).id, String(params['id']), body);
        await new NoContentHTTPResponse().reply(response);
    }

    public async delete({ params }: Request, response: Response) {
        await this.importService.delete(String(params['id']));
        await new NoContentHTTPResponse().reply(response);
    }

    public async retry({ params }: Request, response: Response) {
        await this.importService.retry(String(params['id']));
        await new NoContentHTTPResponse().reply(response);
    }
}
