import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { Habit } from '../../../package';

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
import { MusicTokens } from '../../music';
import { IHabitService } from '../../music/interfaces/music.service.interface';

import { HABIT_PARAMS, LIST_CREATE, LIST_SONG_PARAMS, LIST_SONGS, LIST_UPDATE } from '../consts/schemas.const';
import { IListService } from '../interfaces/list.service.interface';
import { ListsTokens } from '../lists.tokens';

/** What each person has of its own: favourites and lists */
@injectable()
export class ListsController implements IHTTPController {
    public readonly path = '/mine';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) private readonly guard: Pick<IGuard, 'use'>,
        @inject(ListsTokens.IListService) lists: IListService,
        @inject(MusicTokens.IHabitService) habits: Pick<IHabitService, 'one'>,
    ) {
        const { GET, POST, PUT, PATCH, DELETE } = EHTTPMethod;
        const id = ({ params }: Request) => String(params['id']);

        this.routes = [
            this.route(GET, '/', (who) => lists.mine(who)),
            this.route(GET, '/favorites', (who) => lists.favorites(who)),
            this.route(PUT, '/favorites/:id', (who, request) => lists.setFavorite(who, id(request), true)),
            this.route(DELETE, '/favorites/:id', (who, request) => lists.setFavorite(who, id(request), false)),
            this.route(GET, '/habits/:habit', (who, { params }) => habits.one(who, params['habit'] as Habit)),
            this.route(POST, '/lists', (who, { body }) => lists.create(who, body), LIST_CREATE),
            this.route(GET, '/lists/:id', (who, request) => lists.one(who, id(request))),
            this.route(PATCH, '/lists/:id', (who, request) => lists.update(who, id(request), request.body), LIST_UPDATE),
            this.route(DELETE, '/lists/:id', (who, request) => lists.delete(who, id(request))),
            this.route(POST, '/lists/:id/songs', (who, request) => lists.add(who, id(request), request.body.ids), LIST_SONGS),
            this.route(PUT, '/lists/:id/songs', (who, request) => lists.sort(who, id(request), request.body.ids), LIST_SONGS),
            this.route(DELETE, '/lists/:id/songs/:song', (who, request) =>
                lists.remove(who, id(request), String(request.params['song'])),
            ),
        ];
    }

    private route(
        method: EHTTPMethod,
        path: string,
        work: (who: string, request: Request) => Promise<unknown>,
        body?: object,
    ): IHTTPRoute {
        const params = path.includes(':habit')
            ? HABIT_PARAMS
            : path.includes(':song')
              ? LIST_SONG_PARAMS
              : path.includes(':id')
                ? ID_PARAMS
                : undefined;

        return {
            method,
            path,
            action: async (request: Request, response: Response) => {
                const result = await work(currentUser(response).id, request);

                await (result === undefined
                    ? new NoContentHTTPResponse()
                    : path === '/lists'
                      ? new CreatedHTTPResponse(result)
                      : new HTTPResponse(result, {})
                ).reply(response);
            },
            middlewares: {
                before: [
                    this.guard.use,
                    ...(params ? [new ValidateParams(params)] : []),
                    ...(body ? [new ValidateBody(body)] : []),
                ],
            },
        };
    }
}
