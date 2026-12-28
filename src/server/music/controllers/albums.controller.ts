import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { IMusicService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

@injectable()
export class AlbumsController implements IHTTPController {
    public readonly path = '/albums';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'use'>,
        @inject(MusicTokens.IMusicService) private readonly musicService: Pick<IMusicService, 'album' | 'albums'>,
    ) {
        this.middlewares = { before: [guard.use] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.list.bind(this) },
            {
                method: EHTTPMethod.GET,
                path: '/:id',
                action: this.get.bind(this),
                middlewares: { before: [new ValidateParams(ID_PARAMS)] },
            },
        ];
    }

    public async list(_request: Request, response: Response) {
        await new HTTPResponse(await this.musicService.albums(), {}).reply(response);
    }

    public async get({ params }: Request, response: Response) {
        await new HTTPResponse(await this.musicService.album(String(params['id'])), {}).reply(response);
    }
}
