import { Container } from 'inversify';

import { AuthTokens, ISessionService } from './auth';
import { CatalogTokens, IArtistTagService, ICheckService, ISyncService, IViewService } from './catalog';
import { CommonTokens, ILoggerService } from './crosscutting/common';
import { DatabaseTokens, IDatabaseService } from './crosscutting/database';
import { IMetricsService, MetricsTokens } from './crosscutting/metrics';
import { IMemoryService, MusicTokens } from './music';
import { IOutsideService, OutsideTokens } from './outside';
import { IStateService, StateTokens } from './state';

const MINUTE = 60_000;
const HOUR = 60;
/** What is asked to others is asked little by little */
const CALM = 5;
/** When nobody is uploading */
const NIGHT = 4;

/** Whatever does not wait for a request. Returns how to stop it */
export async function startBackground(container: Container): Promise<() => Promise<void>> {
    const logger = container.get<ILoggerService>(CommonTokens.ILoggerService);
    const database = container.get<IDatabaseService>(DatabaseTokens.IDatabase);
    const metrics = container.get<IMetricsService>(MetricsTokens.IMetricsService);
    const state = container.get<IStateService>(StateTokens.IStateService);
    const sessions = container.get<ISessionService>(AuthTokens.ISessionService);
    const sync = container.get<ISyncService>(CatalogTokens.ISyncService);
    const views = container.get<IViewService>(CatalogTokens.IViewService);
    const outside = container.get<IOutsideService>(OutsideTokens.IOutsideService);
    const check = container.get<ICheckService>(CatalogTokens.ICheckService);

    await database.migrate();
    await container.get<IMemoryService>(MusicTokens.IMemoryService).start();

    // It can take a while the first time, and Vitral may be down. Whoever needs it waits for it, and tries again
    void container
        .get<IArtistTagService>(CatalogTokens.IArtistTagService)
        .settle()
        .catch((error) => logger.warn('The tags of the artists are not written in Vitral yet', { error }));

    /** One at a time, even when it takes longer than the wait */
    const every = (minutes: number, name: string, task: () => Promise<unknown>) => {
        let running = false;
        const run = async () => {
            if (running) {
                return;
            }

            running = true;

            try {
                await metrics.measure('tasks', { task: name }, task);
            } catch (error) {
                metrics.count('failures', { task: name });
                logger.error('Task failed', { task: name, error });
            } finally {
                running = false;
            }
        };

        // Known from the beginning: the first failure is seen as one more
        metrics.start('failures', { task: name });

        return setInterval(run, minutes * MINUTE);
    };

    const timers = [
        every(1, 'sync', () => sync.retry()),
        every(1, 'views', () => views.refresh()),
        every(CALM, 'outside', () => outside.learn()),
        every(CALM, 'state', () => state.look()),
        every(HOUR, 'sessions', () => sessions.clean()),
        every(HOUR, 'check', async () => {
            if (new Date().getHours() === NIGHT) {
                await check.compare();
                await check.clean();
            }
        }),
    ];

    const stopMetrics = await metrics.serve();
    // The numbers are there from the beginning, and nobody waits for them
    void state.look().catch((error) => logger.error('Task failed', { task: 'state', error }));

    return async () => {
        stopMetrics();
        timers.forEach(clearInterval);
        await database.close();
    };
}
