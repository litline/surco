import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody, ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import { DEVICE_QUERY, DEVICE_SONGS, REPORT, SONG_ANSWER, SONG_OFFER, SONG_PRINT } from '../consts/schemas.const';
import { networkOf } from '../functions/network-of.function';
import { IDeviceService, ISharingService } from '../interfaces/sharing.service.interface';
import { SharingTokens } from '../sharing.tokens';

/** Cloudflare closes what says nothing for 100 seconds */
const ALIVE = 25_000;
/** The browser opens it again by itself, and then it is looked at again whether this person can listen */
const LIFE = 10 * 60_000;

/** Puts devices in contact, so that one gives another the songs that it has. The bytes never go through here */
@injectable()
export class SharingController implements IHTTPController {
    public readonly path = '/sharing';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) guard: Pick<IGuard, 'can' | 'use'>,
        @inject(SharingTokens.IDeviceService) private readonly devices: IDeviceService,
        @inject(SharingTokens.ISharingService) private readonly sharing: ISharingService,
    ) {
        const { GET, POST, PUT } = EHTTPMethod;
        const id = new ValidateParams(ID_PARAMS);
        const takes = (schema: object) => ({ before: [guard.use, new ValidateBody(schema)] });

        this.routes = [
            { method: GET, action: this.stats.bind(this), middlewares: { before: [guard.can('members')] } },
            {
                method: GET,
                path: '/events',
                action: this.events.bind(this),
                middlewares: { before: [guard.use, new ValidateQuery(DEVICE_QUERY)] },
            },
            {
                method: PUT,
                path: '/devices/:id',
                action: this.setSongs.bind(this),
                middlewares: { before: [guard.use, id, new ValidateBody(DEVICE_SONGS)] },
            },
            { method: POST, path: '/offers', action: this.offer.bind(this), middlewares: takes(SONG_OFFER) },
            {
                method: POST,
                path: '/offers/:id/answer',
                action: this.answer.bind(this),
                middlewares: { before: [guard.use, id, new ValidateBody(SONG_ANSWER)] },
            },
            { method: POST, path: '/prints', action: this.print.bind(this), middlewares: takes(SONG_PRINT) },
            { method: POST, path: '/reports', action: this.report.bind(this), middlewares: takes(REPORT) },
        ];
    }

    public async stats(_request: Request, response: Response) {
        await new HTTPResponse(await this.sharing.stats(), {}).reply(response);
    }

    /** While it is open, this device gives what it has. It is told who wants something (server-sent events) */
    public async events(request: Request, response: Response) {
        const device = String(request.query['device']);
        const close = this.devices.open(device, currentUser(response).id, networkOf(request), (offer) =>
            response.write(`event: offer\ndata: ${JSON.stringify(offer)}\n\n`),
        );
        const alive = setInterval(() => response.write(':\n\n'), ALIVE);
        const life = setTimeout(() => response.end(), LIFE);

        response.on('close', () => {
            clearInterval(alive);
            clearTimeout(life);
            close();
        });
        response.writeHead(200, {
            'content-type': 'text/event-stream',
            'cache-control': 'no-store, no-transform',
            'x-accel-buffering': 'no',
        });
        response.write('retry: 2000\n\n');
    }

    public async setSongs({ params, body }: Request, response: Response) {
        this.devices.setSongs(String(params['id']), currentUser(response).id, body.songs);
        await new NoContentHTTPResponse().reply(response);
    }

    public async offer(request: Request, response: Response) {
        const { song, sdp } = request.body;

        await this.sharing.check(song);
        await new HTTPResponse(await this.devices.connect(song, sdp, networkOf(request)), {}).reply(response);
    }

    public async answer({ params, body }: Request, response: Response) {
        this.devices.answer(String(params['id']), currentUser(response).id, body.sdp);
        await new NoContentHTTPResponse().reply(response);
    }

    public async print({ body }: Request, response: Response) {
        await this.sharing.savePrint(currentUser(response).id, body.song, body.print);
        await new NoContentHTTPResponse().reply(response);
    }

    public async report({ body }: Request, response: Response) {
        await this.sharing.report(body);
        await new NoContentHTTPResponse().reply(response);
    }
}
