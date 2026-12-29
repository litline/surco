import { MetricsService } from '../src/server/crosscutting/metrics/services/metrics.service';

import { getLoggerService } from './logger-service.mock';

/** The real one, without a port. `read` is one of its lines, as `surco_plays_total{from="mix",new="yes"}` */
export function getMetrics() {
    const metrics = new MetricsService({}, getLoggerService());
    const read = async (line: string) => {
        const found = (await metrics.text()).split('\n').find((one) => one.startsWith(`${line} `));

        return found && Number(found.slice(line.length + 1));
    };

    return Object.assign(metrics, { read });
}
