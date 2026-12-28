import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AccessTokens, IAccessService } from '../../access';
import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateParams } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { coverType } from '../functions/cover-type.function';
import { IMusicService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

const PARAMS = {
    ...ID_PARAMS,
    properties: { ...ID_PARAMS.properties, size: { type: 'string', enum: ['small', 'large'] } },
};

@injectable()
export class CoversController implements IHTTPController {
    public readonly path = '/covers';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'use'>,
        @inject(AccessTokens.IAccessService) private readonly accessService: Pick<IAccessService, 'permissions'>,
        @inject(MusicTokens.IMusicService) private readonly musicService: Pick<IMusicService, 'cover'>,
    ) {
        this.middlewares = { before: [guard.use] };
        this.routes = [
            {
                method: EHTTPMethod.GET,
                path: '/:id/:size',
                action: this.get.bind(this),
                middlewares: { before: [new ValidateParams(PARAMS)] },
            },
        ];
    }

    public async get({ params }: Request, response: Response) {
        const permissions = await this.accessService.permissions(currentUser(response).id);
        const image = await this.musicService.cover(
            String(params['id']),
            params['size'] as 'large' | 'small',
            permissions.has('catalog:manage'),
        );

        // Another cover has another address. `private`: only the browser keeps it, and not who is in the middle
        response.header('Cache-Control', 'private, max-age=31536000, immutable');
        response.type(coverType(image) ?? 'image/webp').send(image);
    }
}
