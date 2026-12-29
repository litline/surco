import { Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { SongOrder } from '../../../package';

import { AuthTokens, IGuard } from '../../auth';
import { currentUser } from '../../auth/functions/current-user.function';
import { ValidateBody, ValidateParams, ValidateQuery } from '../../crosscutting/common/middlewares';
import { ID_PARAMS } from '../../crosscutting/common/schemas/id-params.schema';
import { HTTPResponse, NoContentHTTPResponse } from '../../crosscutting/http-server/classes/responses';
import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';
import { IHTTPController, IHTTPMiddleware, IHTTPRoute } from '../../crosscutting/http-server/interfaces';

import {
    ARTISTS_QUERY,
    FILTER_ARTISTS_QUERY,
    FILTERS_QUERY,
    PLAY,
    SEARCH_QUERY,
    SONGS_AVAILABLE,
    SONGS_QUERY,
} from '../consts/schemas.const';
import { toFilter } from '../../../music/to-filter.function';
import { IArtistService, IListenService, IMusicService, ISongService } from '../interfaces/music.service.interface';
import { MusicTokens } from '../music.tokens';

/** Whoever does not ask for a part of them has all of them */
const toPage = ({ limit, offset }: Request['query']) =>
    limit === undefined && offset === undefined
        ? undefined
        : { ...(limit !== undefined && { limit: Number(limit) }), offset: Number(offset ?? 0) };

/** What listeners see and hear, except records and covers */
@injectable()
export class MusicController implements IHTTPController {
    public readonly path = '/';
    public readonly routes: IHTTPRoute[];

    constructor(
        @inject(AuthTokens.IGuard) private readonly guard: Pick<IGuard, 'use'>,
        @inject(MusicTokens.IMusicService) music: Pick<IMusicService, 'home'>,
        @inject(MusicTokens.IArtistService) artists: IArtistService,
        @inject(MusicTokens.ISongService) songs: ISongService,
        @inject(MusicTokens.IListenService) listen: IListenService,
    ) {
        const { GET, POST } = EHTTPMethod;
        const who = (response: Response) => currentUser(response).id;
        const id = ({ params }: Request) => String(params['id']);

        this.routes = [
            this.route(GET, '/home', (_request, response) => music.home(who(response))),
            this.route(
                GET,
                '/artists',
                ({ query: { limit, after } }) =>
                    limit === undefined && after === undefined
                        ? artists.all()
                        : artists.page({
                              ...(limit !== undefined && { limit: Number(limit) }),
                              ...(after !== undefined && { after: String(after) }),
                          }),
                ARTISTS_QUERY,
            ),
            // Before the one of each artist, which would take it as its id
            this.route(GET, '/artists/highlights', (_request, response) => artists.highlights(who(response))),
            this.route(GET, '/artists/:id', (request) => artists.one(id(request))),
            this.route(
                GET,
                '/songs',
                ({ query }) => songs.songs(toFilter(query), query['order'] as SongOrder | undefined, toPage(query)),
                SONGS_QUERY,
            ),
            this.route(POST, '/songs/available', ({ body }) => songs.available(body.ids), undefined, SONGS_AVAILABLE),
            this.route(
                GET,
                '/filters',
                async ({ query }) => ({ ...(await songs.filters()), ...(query['artists'] === 'false' && { artists: [] }) }),
                FILTERS_QUERY,
            ),
            this.route(
                GET,
                '/filters/artists',
                ({ query: { q = '', ids } }) =>
                    ids === undefined ? songs.artistsLike(String(q)) : songs.artistsOf([ids].flat() as string[]),
                FILTER_ARTISTS_QUERY,
            ),
            this.route(GET, '/search', ({ query }) => songs.search(String(query['q'])), SEARCH_QUERY),
            this.route(GET, '/views/:id', (request) => songs.view(id(request))),
            this.route(GET, '/tracks/:id/download', (request, response) => listen.download(who(response), id(request))),
            this.route(
                POST,
                '/tracks/:id/plays',
                (request, response) => listen.play(who(response), id(request), request.body),
                undefined,
                PLAY,
            ),
        ];
    }

    private route(
        method: EHTTPMethod,
        path: string,
        work: (request: Request, response: Response) => Promise<unknown>,
        query?: object,
        body?: object,
    ): IHTTPRoute {
        const before: IHTTPMiddleware[] = [
            // In each one: this controller has the same path as all the others
            this.guard.use,
            ...(path.includes(':id') ? [new ValidateParams(ID_PARAMS)] : []),
            ...(query ? [new ValidateQuery(query)] : []),
            ...(body ? [new ValidateBody(body)] : []),
        ];

        return {
            method,
            path,
            action: async (request, response) => {
                const result = await work(request, response);

                await (result === undefined ? new NoContentHTTPResponse() : new HTTPResponse(result, {})).reply(response);
            },
            middlewares: { before },
        };
    }
}
