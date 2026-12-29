import express from 'express';

import { ADA, BOB } from '@mocks/database.mock';
import { getLoggerService } from '@mocks/logger-service.mock';
import { serve } from '@mocks/serve.mock';

import { EHTTPMethod } from '../../crosscutting/http-server/enums/http-method.enum';

import { Audit } from './audit.middleware';

describe('Audit', () => {
    it('should write who changed what is of everybody, and nothing of what is of each one', async () => {
        const logger = getLoggerService();
        const statuses: Record<string, number> = { '/uploads/known': 200 };
        const answer = (request: express.Request, response: express.Response) => {
            if (!request.headers['x-nobody']) {
                response.locals['session'] = { user: { id: ADA, name: 'Ada', email: 'ada@example.com' } };
            }

            response.sendStatus(Number(request.headers['x-status'] ?? statuses[request.path] ?? 204));
        };
        const { GET, POST, PUT, PATCH, DELETE } = EHTTPMethod;
        const paths: (readonly [EHTTPMethod, string])[] = [
            ...([[GET, '/catalog/albums/:id'], [PATCH, '/catalog/albums/:id'], [POST, '/catalog/albums']] as const),
            ...([[PUT, '/catalog/albums/:id/state'], [POST, '/catalog/files/:id/restore']] as const),
            ...([[DELETE, '/uploads/:id'], [POST, '/uploads/known'], [POST, '/catalog/check']] as const),
            ...([[POST, '/imports'], [POST, '/imports/next'], [PATCH, '/imports/:id'], [POST, '/imports/:id/retry']] as const),
            ...([[PUT, '/mine/favorites/:id'], [POST, '/tracks/:id/plays']] as const),
        ];
        const { call } = await serve({
            path: '/api',
            middlewares: { before: [new Audit(logger)] },
            routes: paths.map(([method, path]) => ({ method, path, action: answer })),
        });

        for (const [method, path] of paths) {
            const body = method === GET ? undefined : { state: 'published' };

            await call(method.toUpperCase(), `/api${path.replace(':id', BOB)}`, body);
        }

        const lines = vi.mocked(logger.audit).mock.calls;
        expect(lines.map(([message]) => message)).toStrictEqual([
            'catalog.albums.update success',
            'catalog.albums.create success',
            'catalog.albums.state.set success',
            'catalog.files.restore success',
            'uploads.delete success',
            'imports.create success',
            'imports.retry success',
        ]);
        expect(lines[2][1]).toStrictEqual({
            ...{ action: 'catalog.albums.state.set', outcome: 'success', status: 204, method: 'PUT' },
            ...{ path: `/api/catalog/albums/${BOB}/state`, actor_id: ADA, target_id: BOB },
            ...{ changed: 'state', state: 'published' },
        });

        await call('POST', '/api/catalog/albums', {}, { 'x-status': '403', 'x-nobody': '1' });
        await call('POST', '/api/catalog/albums', {}, { 'x-status': '500' });
        expect(lines.slice(7).map(([message, { actor_id }]) => [message, actor_id])).toStrictEqual([
            ['catalog.albums.create denied', undefined],
            ['catalog.albums.create failure', ADA],
        ]);
    });
});
