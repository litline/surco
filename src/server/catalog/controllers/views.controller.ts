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
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { CatalogTokens } from '../catalog.tokens';
import { ARTIST_NAMES, ARTIST_SPLIT, PHOTO, VIEW_CREATE, VIEW_UPDATE, VIEWS_ORDER } from '../consts/schemas.const';
import { IArtistNamesService, IViewService } from '../interfaces/services.interface';

/** What the first screen has, and the photos and the names of the artists */
@injectable()
export class ViewsController implements IHTTPController {
    public readonly path = '/catalog';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) private readonly guard: Pick<IGuard, 'can'>,
        @inject(CatalogTokens.IViewService) views: IViewService,
        @inject(CatalogTokens.IArtistNamesService) artists: IArtistNamesService,
    ) {
        const { GET, POST, PUT, PATCH, DELETE } = EHTTPMethod;
        const who = (response: Response) => currentUser(response).id;
        const id = ({ params }: Request) => String(params['id']);

        this.routes = [
            this.route(GET, '/views', () => views.all()),
            this.route(
                POST,
                '/views',
                async ({ body }, response) => views.one(await views.create(who(response), body)),
                VIEW_CREATE,
            ),
            this.route(PUT, '/views/order', ({ body }) => views.sort(body.ids), VIEWS_ORDER),
            this.route(
                PATCH,
                '/views/:id',
                async (request, response) => {
                    await views.update(who(response), id(request), request.body);

                    return views.one(id(request));
                },
                VIEW_UPDATE,
            ),
            this.route(
                PUT,
                '/views/:id/cover',
                async (request, response) => {
                    await views.setCover(who(response), id(request), request.body);

                    return views.one(id(request));
                },
                PHOTO,
            ),
            this.route(DELETE, '/views/:id', (request, response) => views.delete(who(response), id(request))),
            this.route(
                PUT,
                '/artists/:id/photo',
                (request, response) => views.setPhoto(who(response), id(request), request.body),
                PHOTO,
            ),
            this.route(GET, '/artists/:id', (request) => artists.one(id(request))),
            this.route(
                PUT,
                '/artists/:id',
                async (request, response) => {
                    await artists.update(who(response), id(request), request.body);

                    return artists.one(id(request));
                },
                ARTIST_NAMES,
            ),
            this.route(
                POST,
                '/artists/:id/split',
                async (request, response) => artists.one(await artists.split(who(response), id(request), request.body)),
                ARTIST_SPLIT,
            ),
        ];
    }

    private route(
        method: EHTTPMethod,
        path: string,
        work: (request: Request, response: Response) => Promise<unknown>,
        body?: object,
    ): IHTTPRoute {
        return {
            method,
            path,
            action: async (request, response) => {
                const result = await work(request, response);

                await (result === undefined
                    ? new NoContentHTTPResponse()
                    : method === EHTTPMethod.POST
                      ? new CreatedHTTPResponse(result)
                      : new HTTPResponse(result, {})
                ).reply(response);
            },
            middlewares: {
                before: [
                    this.guard.can('catalog:manage'),
                    ...(path.includes(':id') ? [new ValidateParams(ID_PARAMS)] : []),
                    ...(body ? [new ValidateBody(body)] : []),
                ],
            },
        };
    }
}
