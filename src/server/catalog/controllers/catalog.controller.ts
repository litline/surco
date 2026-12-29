import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, ICurrentSession, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { forbidden } from '../../crosscutting/common/errors/http-error';
import { ValidateBody, ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import {
    CreatedHTTPResponse,
    HTTPResponse,
    NoContentHTTPResponse,
} from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IOutsideService, OutsideTokens } from '../../outside';

import { CatalogTokens } from '../catalog.tokens';
import {
    ALBUM_CREATE,
    ALBUM_STATE,
    ALBUM_UPDATE,
    COVER,
    EDITION,
    HOMONYMS,
    TRACK_STATE,
} from '../consts/schemas.const';
import { IAlbumService, ICatalogService, ICheckService, IFileService } from '../interfaces/services.interface';

type Work = (request: Request, response: Response) => Promise<unknown>;

/** Everything of who keeps the catalogue */
@injectable()
export class CatalogController implements IHTTPController {
    public readonly path = '/catalog';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'can'>,
        @inject(CatalogTokens.ICatalogService) private readonly catalogService: ICatalogService,
        @inject(CatalogTokens.IAlbumService) private readonly albumService: IAlbumService,
        @inject(CatalogTokens.IFileService) private readonly fileService: IFileService,
        @inject(CatalogTokens.ICheckService) private readonly checkService: Pick<ICheckService, 'compare'>,
        @inject(OutsideTokens.IOutsideService) outside: Pick<IOutsideService, 'compare' | 'homonyms' | 'ready' | 'suggest'>,
    ) {
        const { GET, POST, PUT, PATCH, DELETE } = EHTTPMethod;
        const albums = this.albumService;
        const files = this.fileService;
        const who = (response: Response) => currentUser(response).id;
        const id = ({ params }: Request) => String(params['id']);

        this.middlewares = { before: [guard.can('catalog:manage')] };
        this.routes = [
            this.route(GET, '/', () => this.catalogService.all()),
            this.route(GET, '/vocabulary', async () => ({
                ...(await this.catalogService.vocabulary()),
                suggestions: outside.ready,
            })),
            this.route(POST, '/check', () => this.checkService.compare()),
            this.route(
                POST,
                '/edition',
                async ({ body }) => ({ edition: await outside.compare(body) }),
                EDITION,
            ),
            this.route(
                POST,
                '/homonyms',
                async ({ body }) => ({ others: await outside.homonyms(body.records) }),
                HOMONYMS,
            ),
            {
                method: POST,
                path: '/albums',
                action: this.create.bind(this),
                middlewares: { before: [new ValidateBody(ALBUM_CREATE)] },
            },
            this.route(GET, '/albums/:id', (request) => this.catalogService.album(id(request))),
            this.route(GET, '/albums/:id/suggestion', async (request) => ({
                suggestion: await outside.suggest(id(request)),
            })),
            this.change(PATCH, '/albums/:id', ALBUM_UPDATE, (request, response) =>
                albums.update(who(response), id(request), request.body),
            ),
            this.change(PUT, '/albums/:id/state', ALBUM_STATE, (request, response) =>
                albums.setState(who(response), id(request), request.body.state),
            ),
            this.change(PUT, '/albums/:id/cover', COVER, (request, response) =>
                albums.setCover(who(response), id(request), request.body),
            ),
            this.route(
                PATCH,
                '/tracks/:id',
                (request, response) => albums.withdrawTrack(who(response), id(request), request.body.withdrawn),
                TRACK_STATE,
            ),
            this.route(DELETE, '/files/:id', (request, response) => files.trash(who(response), id(request))),
            this.route(POST, '/files/:id/restore', (request, response) => files.restore(who(response), id(request))),
        ];
    }

    public async create({ body }: Request, response: Response) {
        // What there is, and who is who, are changed by somebody who sees it
        if ((response.locals['session'] as ICurrentSession).onlyDrafts && (body.albumId || body.aliases)) {
            throw forbidden('A key can only make new drafts');
        }

        const id = await this.albumService.create(currentUser(response).id, body);

        await new CreatedHTTPResponse(await this.catalogService.album(id)).reply(response);
    }

    /** Answers with the record as it is after it */
    private change(method: EHTTPMethod, path: string, body: object, work: Work) {
        return this.route(
            method,
            path,
            async (request, response) => {
                await work(request, response);

                return this.catalogService.album(String(request.params['id']));
            },
            body,
        );
    }

    private route(method: EHTTPMethod, path: string, work: Work, body?: object): IHTTPRoute {
        return {
            method,
            path,
            action: async (request, response) => {
                const result = await work(request, response);

                await (result === undefined ? new NoContentHTTPResponse() : new HTTPResponse(result, {})).reply(response);
            },
            middlewares: {
                before: [
                    ...(path.includes(':id') ? [new ValidateParams(ID_PARAMS)] : []),
                    ...(body ? [new ValidateBody(body)] : []),
                ],
            },
        };
    }
}
