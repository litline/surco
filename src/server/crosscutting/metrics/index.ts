import { ContainerModule } from 'inversify';

import { IHTTPMiddleware } from '../http-server/interfaces/http-middleware.interface';

import { IMetricsService } from './interfaces/metrics.service.interface';
import { MetricsTokens } from './metrics.tokens';
import { Measure } from './middlewares/measure.middleware';
import { MetricsService } from './services/metrics.service';

const metricsModule = new ContainerModule(({ bind }) => {
    bind<IMetricsService>(MetricsTokens.IMetricsService).to(MetricsService).inSingletonScope();
    bind<IHTTPMiddleware>(MetricsTokens.IMeasure).to(Measure);
});

export { IMetricsService, metricsModule, MetricsTokens };
