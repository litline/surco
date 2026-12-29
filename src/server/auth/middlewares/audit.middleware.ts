import { NextFunction, Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { CommonTokens, ILoggerService } from '../../crosscutting/common';
import { IHTTPMiddleware } from '../../crosscutting/http-server/interfaces';

import { ICurrentSession } from '../interfaces';

/** What is of everybody. Lists, favourites and what is listened to are of each one: they are never written */
const SHARED = /^\/api\/(catalog|imports|keys|uploads)(\/|$)/;
/** They change nothing by themselves */
const QUESTIONS = ['uploads.known', 'catalog.check', 'catalog.edition', 'imports.next', 'imports.update'];
const VERBS: Record<string, string> = { POST: 'create', PUT: 'set', PATCH: 'update', DELETE: 'delete' };

/** Who changes the catalogue, in the logs, once it is known how it ended. With the same fields as Bia */
@injectable()
export class Audit implements IHTTPMiddleware {
    constructor(@inject(CommonTokens.ILoggerService) private readonly logger: Pick<ILoggerService, 'audit'>) {}

    handle(request: Request, response: Response, next: NextFunction) {
        const { method, originalUrl } = request;
        const [path] = originalUrl.split('?');

        if (!VERBS[method] || !SHARED.test(path)) {
            next();
            return;
        }

        response.on('finish', () => {
            const { params = {}, body } = request;
            const action = actionOf(method, path);

            if (QUESTIONS.includes(action)) {
                return;
            }

            const { statusCode: status } = response;
            const outcome = status < 400 ? 'success' : status === 401 || status === 403 ? 'denied' : 'failure';
            const session = response.locals['session'] as ICurrentSession | undefined;

            this.logger.audit(`${action} ${outcome}`, {
                ...{ action, outcome, status, method, path },
                actor_id: session?.user.id,
                ...(session?.onlyDrafts && { key_id: session.id }),
                target_id: params['id'],
                // Their names, and not what they say
                ...(body && typeof body === 'object' && { changed: Object.keys(body).join(',') || undefined }),
                ...(typeof body?.state === 'string' && { state: body.state.slice(0, 20) }),
            });
        });
        next();
    }
}

const ID = /^[\da-f-]{36}$/i;

/** `PUT /api/catalog/albums/<id>/state` is `catalog.albums.state.set`, and `POST /api/uploads`, `uploads.create` */
function actionOf(method: string, path: string) {
    const parts = path.split('/').filter(Boolean).slice(1);
    const names = parts.filter((part) => !ID.test(part)).map((part) => part.replace(/[^\w-]/g, '').slice(0, 30));
    // What is done to one is already a verb
    const said = method === 'POST' && (names.length < parts.length || ['known', 'check', 'edition', 'next'].includes(names.at(-1)!));

    return [...names, ...(said ? [] : [VERBS[method]])].join('.');
}
