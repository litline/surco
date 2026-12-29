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

import { kindOf } from '../functions/kind-of.function';
import { IUploadService } from '../interfaces/upload.service.interface';
import { UploadsTokens } from '../uploads.tokens';

const FILE = {
    name: { type: 'string', minLength: 1, maxLength: 1024 },
    path: { type: 'string', maxLength: 4096 },
    size: { type: 'integer', minimum: 0 },
    modifiedAt: { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}(\\.\\d+)?Z$' },
};
const TEXT = { type: 'string', maxLength: 300 };

const KNOWN = {
    type: 'object',
    properties: {
        files: {
            type: 'array',
            minItems: 1,
            maxItems: 100,
            items: { type: 'object', properties: FILE, required: Object.keys(FILE), additionalProperties: false },
        },
    },
    required: ['files'],
    additionalProperties: false,
};

const CREATE = {
    type: 'object',
    properties: {
        ...FILE,
        type: { type: 'string', maxLength: 255 },
        metadata: {
            type: 'object',
            properties: { title: TEXT, artist: TEXT, album: TEXT, duration: { type: 'number', minimum: 0 } },
            additionalProperties: false,
        },
    },
    required: ['name', 'size'],
    additionalProperties: false,
};

@injectable()
export class UploadsController implements IHTTPController {
    public readonly path = '/uploads';
    public readonly middlewares: { before: IHTTPMiddleware[] };
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'can'>,
        @inject(UploadsTokens.IUploadService) private readonly uploadService: IUploadService,
    ) {
        const withId = { before: [new ValidateParams(ID_PARAMS)] };

        const songs = guard.can('uploads:manage');
        /** Who keeps the catalogue also changes its covers, without being able to bring songs */
        const canBring: IHTTPMiddleware = {
            handle: (request, response, next) =>
                kindOf(request.body.type, request.body.name) === 'image'
                    ? next()
                    : songs.handle(request, response, next),
        };

        this.middlewares = { before: [guard.can('catalog:manage')] };
        this.routes = [
            {
                method: EHTTPMethod.POST,
                action: this.create.bind(this),
                middlewares: { before: [new ValidateBody(CREATE), canBring] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/known',
                action: this.known.bind(this),
                middlewares: { before: [new ValidateBody(KNOWN)] },
            },
            {
                method: EHTTPMethod.POST,
                path: '/:id/complete',
                action: this.complete.bind(this),
                middlewares: withId,
            },
            { method: EHTTPMethod.DELETE, path: '/:id', action: this.cancel.bind(this), middlewares: withId },
        ];
    }

    public async create({ body }: Request, response: Response) {
        const upload = await this.uploadService.create(currentUser(response).id, body);

        await new CreatedHTTPResponse(upload).reply(response);
    }

    public async known({ body }: Request, response: Response) {
        await new HTTPResponse(await this.uploadService.known(body.files), {}).reply(response);
    }

    public async complete({ params }: Request, response: Response) {
        await this.uploadService.complete(String(params['id']));
        await new NoContentHTTPResponse().reply(response);
    }

    public async cancel({ params }: Request, response: Response) {
        await this.uploadService.cancel(String(params['id']));
        await new NoContentHTTPResponse().reply(response);
    }
}
