import { Container } from 'inversify';

import { AuthTokens, ISessionService } from './auth';
import { CatalogTokens, ICheckService, ISyncService, IViewService } from './catalog';
import { CommonTokens, ILoggerService } from './crosscutting/common';
import { DatabaseTokens, IDatabaseService } from './crosscutting/database';
import { IMemoryService, MusicTokens } from './music';

const MINUTE = 60_000;
const HOUR = 60;
/** When nobody is uploading */
const NIGHT = 4;

/** Whatever does not wait for a request. Returns how to stop it */
export async function startBackground(container: Container): Promise<() => Promise<void>> {
    const logger = container.get<ILoggerService>(CommonTokens.ILoggerService);
    const database = container.get<IDatabaseService>(DatabaseTokens.IDatabase);
    const sessions = container.get<ISessionService>(AuthTokens.ISessionService);
    const sync = container.get<ISyncService>(CatalogTokens.ISyncService);
    const views = container.get<IViewService>(CatalogTokens.IViewService);
    const check = container.get<ICheckService>(CatalogTokens.ICheckService);

    await database.migrate();
    await container.get<IMemoryService>(MusicTokens.IMemoryService).start();

    /** One at a time, even when it takes longer than the wait */
    const every = (minutes: number, name: string, task: () => Promise<unknown>) => {
        let running = false;
        const run = async () => {
            if (running) {
                return;
            }

            running = true;

            try {
                await task();
            } catch (error) {
                logger.error('Task failed', { task: name, error });
            } finally {
                running = false;
            }
        };

        return setInterval(run, minutes * MINUTE);
    };

    const timers = [
        every(1, 'sync', () => sync.retry()),
        every(1, 'views', () => views.refresh()),
        every(HOUR, 'sessions', () => sessions.clean()),
        every(HOUR, 'check', async () => {
            if (new Date().getHours() === NIGHT) {
                await check.compare();
                await check.clean();
            }
        }),
    ];

    return async () => {
        timers.forEach(clearInterval);
        await database.close();
    };
}
