import { once } from 'node:events';
import { createServer } from 'node:http';

import { inject, injectable } from 'inversify';
import { collectDefaultMetrics, Counter, Gauge, Histogram, Registry } from 'prom-client';

import { CommonTokens, IEnvironmentService, ILoggerService } from '../../common';

import { COUNTERS, GAUGES, TIMES } from '../consts/metrics.const';
import {
    CounterLabels,
    CounterName,
    GaugeLabels,
    GaugeName,
    IMetricsService,
    TimeLabels,
    TimeName,
} from '../interfaces/metrics.service.interface';

@injectable()
export class MetricsService implements IMetricsService {
    private readonly registry = new Registry();
    private readonly counters;
    private readonly gauges;
    private readonly times;

    constructor(
        @inject(CommonTokens.IEnvironmentService) private readonly environment: Pick<IEnvironmentService, 'metricsPort'>,
        @inject(CommonTokens.ILoggerService) private readonly logger: Pick<ILoggerService, 'error' | 'info'>,
    ) {
        const registers = [this.registry];
        const all = <T extends string, D, M>(definitions: Record<T, D>, create: (definition: D) => M) =>
            Object.fromEntries(
                Object.entries<D>(definitions).map(([name, definition]) => [name, create(definition)]),
            ) as Record<T, M>;

        this.counters = all(COUNTERS, (one) => new Counter<string>({ ...one, registers }));
        this.gauges = all(GAUGES, (one) => new Gauge<string>({ ...one, registers }));
        this.times = all(TIMES, (one) => new Histogram<string>({ ...one, buckets: [...one.buckets], registers }));
    }

    public count<T extends CounterName>(name: T, labels: CounterLabels<T>) {
        this.counters[name].inc(labels);
    }

    public start<T extends CounterName>(name: T, labels: CounterLabels<T>) {
        this.counters[name].inc(labels, 0);
    }

    public set<T extends GaugeName>(name: T, labels: GaugeLabels<T>, value: number) {
        this.gauges[name].set(labels, value);
    }

    public time<T extends TimeName>(name: T, labels: TimeLabels<T>, seconds: number) {
        this.times[name].observe(labels, seconds);
    }

    public async measure<T extends TimeName, R>(name: T, labels: TimeLabels<T>, work: () => Promise<R> | R) {
        const start = performance.now();

        try {
            return await work();
        } finally {
            this.time(name, labels, (performance.now() - start) / 1000);
        }
    }

    public text() {
        return this.registry.metrics();
    }

    public async serve() {
        const { metricsPort } = this.environment;

        if (metricsPort === undefined) {
            return () => {};
        }

        // Memory, processor, and how late what is waiting is
        collectDefaultMetrics({ register: this.registry });

        const server = createServer(({ method, url }, response) => {
            if (method !== 'GET' || url !== '/metrics') {
                response.writeHead(404).end();
                return;
            }

            this.text().then(
                (text) => response.writeHead(200, { 'content-type': this.registry.contentType }).end(text),
                (error: unknown) => {
                    this.logger.error('Metrics could not be read', { error });
                    response.writeHead(500).end();
                },
            );
        });

        server.listen(Number(metricsPort));
        await once(server, 'listening');
        this.logger.info('Metrics listening', { port: Number(metricsPort) });

        return () => {
            server.close();
            server.closeAllConnections();
        };
    }
}
