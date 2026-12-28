import { inject, injectable } from 'inversify';
import pg from 'pg';

import { CommonTokens, IEnvironmentService, ILoggerService } from '../../common';

import { migrate } from '../functions/migrate.function';
import { IDatabase, IDatabaseService } from '../interfaces';

const { Client, Pool, types } = pg;

// Sizes are bigint, which arrive as text. Every number up to 9 PB is exact in JavaScript
types.setTypeParser(types.builtins.INT8, Number);

/** Until it tries to listen again */
const RETRY = 5000;

type Queryable = Pick<pg.Pool, 'query'>;

/** PostgreSQL */
@injectable()
export class DatabaseService implements IDatabaseService {
    private readonly pool;
    private listener?: pg.Client;
    private closed = false;

    constructor(
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'databaseUrl'>,
        @inject(CommonTokens.ILoggerService) private readonly loggerService: ILoggerService,
    ) {
        // It does not connect until the first query
        this.pool = new Pool({ connectionString: environment.databaseUrl, max: 10, connectionTimeoutMillis: 10_000 });
        // A connection that was idle: the next query opens another one
        this.pool.on('error', (error) => loggerService.warn('Connection with the database lost', { error }));
    }

    public query<T extends object>(sql: string, params?: unknown[]) {
        return this.run<T>(this.pool, sql, params);
    }

    public async transaction<T>(work: (database: IDatabase) => Promise<T>): Promise<T> {
        const client = await this.pool.connect();
        const database: IDatabase = {
            query: (sql, params) => this.run(client, sql, params),
            // Already inside of one
            transaction: (inner) => inner(database),
        };
        let broken: Error | undefined;

        try {
            await client.query('begin');
            const result = await work(database);
            await client.query('commit');

            return result;
        } catch (error) {
            await client.query('rollback').catch((reason: Error) => (broken = reason));
            throw error;
        } finally {
            client.release(broken);
        }
    }

    public async migrate() {
        const applied = await migrate(this);

        if (applied) {
            this.loggerService.info('Database updated', { migrations: applied });
        }
    }

    /** With a connection of its own: the ones of the pool come and go */
    public async listen(channel: string, told: () => void) {
        const client = new Client({ connectionString: this.environment.databaseUrl, keepAlive: true });
        let lost = false;

        const again = (error?: Error) => {
            if (lost || this.closed) {
                return;
            }

            lost = true;
            this.loggerService.warn('Nobody tells what changes in the database', { error });
            told();
            client.end().catch(() => undefined);
            setTimeout(() => void this.listen(channel, told), RETRY).unref();
        };

        this.listener = client;
        client.on('notification', told);
        client.on('error', again);
        client.on('end', () => again());

        try {
            await client.connect();
            await client.query(`listen ${channel}`);
            told();
        } catch (error) {
            again(error as Error);
        }
    }

    public async close() {
        this.closed = true;
        await this.listener?.end();
        await this.pool.end();
    }

    private async run<T extends object>(queryable: Queryable, sql: string, params?: unknown[]) {
        return (await queryable.query(sql, params)).rows as T[];
    }
}
