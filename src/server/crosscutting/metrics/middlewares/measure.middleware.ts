import { NextFunction, Request, Response } from 'express';
import { inject, injectable } from 'inversify';

import { IHTTPMiddleware } from '../../http-server/interfaces/http-middleware.interface';

import { IMetricsService } from '../interfaces/metrics.service.interface';
import { MetricsTokens } from '../metrics.tokens';

/** What each request takes. By its route and not by its address, which has ids */
@injectable()
export class Measure implements IHTTPMiddleware {
    constructor(@inject(MetricsTokens.IMetricsService) private readonly metrics: Pick<IMetricsService, 'time'>) {}

    handle(request: Request, response: Response, next: NextFunction) {
        const start = performance.now();

        response.on('finish', () => {
            // It stays open until somebody closes it: that is not taking long
            if (String(response.getHeader('content-type')).startsWith('text/event-stream')) {
                return;
            }

            const status = `${Math.floor(response.statusCode / 100)}xx`;
            const labels = { method: request.method, route: routeOf(request), status };

            this.metrics.time('http', labels, (performance.now() - start) / 1000);
        });
        next();
    }
}

function routeOf({ route, baseUrl, originalUrl }: Request) {
    if (route) {
        return `${baseUrl}${route.path}`.replace(/\/+/g, '/').replace(/(.)\/$/, '$1');
    }

    const [path] = originalUrl.split('?');

    // Whoever may not enter, or an address that does not exist
    return path.startsWith('/api/') ? 'refused' : /\.\w+$/.test(path) ? 'file' : 'page';
}
