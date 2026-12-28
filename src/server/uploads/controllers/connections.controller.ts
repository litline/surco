import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody } from '../../crosscutting/common/middlewares';
import { HTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';
import { IVitralService, VitralTokens } from '../../vitral';

const CONNECT = {
    type: 'object',
    properties: { sdp: { type: 'string', minLength: 1, maxLength: 65_536 } },
    required: ['sdp'],
    additionalProperties: false,
};

/** The device, with the address that it has for iroh */
const NODE = {
    type: 'object',
    properties: { endpoint: { type: 'string', pattern: '^[0-9a-f]{64}$' } },
    required: ['endpoint'],
    additionalProperties: false,
};

/** Puts the browser in contact with the transfer service of Vitral. What it can ask there is what it has permission for */
@injectable()
export class ConnectionsController implements IHTTPController {
    public readonly path = '/connections';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'use'>,
        @inject(VitralTokens.IVitralService) private readonly vitral: Pick<IVitralService, 'connect' | 'node' | 'stunUrls'>,
    ) {
        this.middlewares = { before: [guard.use] };
        this.routes = [
            { method: EHTTPMethod.GET, action: this.settings.bind(this) },
            {
                method: EHTTPMethod.POST,
                action: this.connect.bind(this),
                middlewares: { before: [new ValidateBody(CONNECT)] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/node',
                action: this.node.bind(this),
                middlewares: { before: [new ValidateBody(NODE)] },
            },
        ];
    }

    public async settings(_request: Request, response: Response) {
        await new HTTPResponse({ stunUrls: await this.vitral.stunUrls() }, {}).reply(response);
    }

    public async connect({ body }: Request, response: Response) {
        await new HTTPResponse(await this.vitral.connect(currentUser(response).id, body.sdp), {}).reply(response);
    }

    /** For the app of Linux, which has no WebRTC */
    public async node({ body }: Request, response: Response) {
        await new HTTPResponse(await this.vitral.node(currentUser(response).id, body.endpoint), {}).reply(response);
    }
}
