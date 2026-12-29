import { getLoggerService } from '@mocks/logger-service.mock';
import { getMetrics } from '@mocks/metrics.mock';
import { ADA } from '@mocks/database.mock';

import { HTTPServer } from '../http-server/classes/http-server.class';
import { EHTTPMethod } from '../http-server/enums/http-method.enum';

import { Measure } from './middlewares/measure.middleware';
import { MetricsService } from './services/metrics.service';

describe('Metrics', () => {
    it('should be read in a port of their own, and only if there is one', async () => {
        (await new MetricsService({}, getLoggerService()).serve())();

        const logger = getLoggerService();
        const port = '45099';
        const metrics = new MetricsService({ metricsPort: port }, logger);
        const stop = await metrics.serve();

        try {
            metrics.start('failures', { task: 'sync' });
            const answer = await fetch(`http://127.0.0.1:${port}/metrics`);
            const text = await answer.text();
            expect(answer.headers.get('content-type')).toContain('text/plain');
            expect(text).toContain('surco_task_failures_total{task="sync"} 0');
            expect(text).toContain('process_resident_memory_bytes');
            expect((await fetch(`http://127.0.0.1:${port}/`)).status).toBe(404);

            vi.spyOn(metrics, 'text').mockRejectedValueOnce(new Error('No'));
            expect((await fetch(`http://127.0.0.1:${port}/metrics`)).status).toBe(500);
            expect(logger.error).toHaveBeenCalledOnce();
        } finally {
            stop();
        }
    });

    it('should measure what fails too', async () => {
        const metrics = getMetrics();

        await expect(metrics.measure('tasks', { task: 'one' }, () => 3)).resolves.toBe(3);
        await expect(
            metrics.measure('tasks', { task: 'one' }, async () => {
                throw new Error('No');
            }),
        ).rejects.toThrow('No');
        await expect(metrics.read('surco_task_duration_seconds_count{task="one"}')).resolves.toBe(2);
    });

    it('should say what each route takes, without the ids of its address', async () => {
        const metrics = getMetrics();
        const server = new HTTPServer(0);
        const { GET } = EHTTPMethod;
        const songs = {
            path: '/songs',
            routes: [
                { method: GET, action: (_: unknown, response: { json: (body: object) => void }) => response.json([]) },
                {
                    ...{ method: GET, path: '/:id' },
                    action: (_: unknown, response: { sendStatus: (one: number) => void }) => response.sendStatus(404),
                },
                {
                    ...{ method: GET, path: '/:id/events' },
                    action: (_: unknown, response: { type: (one: string) => { end: () => void } }) =>
                        response.type('text/event-stream').end(),
                },
            ],
        };

        server.middleware.add(new Measure(metrics));
        server.controller.add({ path: '/api', routes: [], subControllers: [songs as never] });
        server.app.use((_request, response) => void response.sendStatus(404));
        await server.start();

        try {
            const one = `/api/songs/${ADA}`;

            for (const path of ['/api/songs', `${one}?a=b`, `${one}/events`, '/api/no', '/a.js', '/mine']) {
                await fetch(`http://127.0.0.1:${server.port}${path}`);
            }
        } finally {
            await server.close();
        }

        const text = await metrics.text();
        const count = (route: string, status: string) =>
            metrics.read(`surco_http_request_duration_seconds_count{method="GET",route="${route}",status="${status}"}`);
        await expect(count('/api/songs', '2xx')).resolves.toBe(1);
        await expect(count('/api/songs/:id', '4xx')).resolves.toBe(1);
        await expect(count('refused', '4xx')).resolves.toBe(1);
        await expect(count('file', '4xx')).resolves.toBe(1);
        await expect(count('page', '4xx')).resolves.toBe(1);
        expect(text).not.toContain('events');
        expect(text).not.toContain(ADA);
    });
});
