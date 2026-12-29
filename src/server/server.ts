import 'reflect-metadata';

import {
    AngularNodeAppEngine,
    createNodeRequestHandler,
    isMainModule,
    writeResponseToNodeResponse,
} from '@angular/ssr/node';
import express from 'express';
import { Container } from 'inversify';
import { join } from 'node:path';

// HTTP
import { HTTPServer } from './crosscutting/http-server/classes/http-server.class';
import { NotFoundHTTPResponse } from './crosscutting/http-server/classes/responses';
import { IHTTPController, IHTTPMiddleware } from './crosscutting/http-server/interfaces';
// Modules
import { accessModule } from './access';
import { authModule, AuthTokens } from './auth';
import { catalogModule, CatalogTokens } from './catalog';
import {
    commonModule,
    CommonTokens,
    IEnvironmentService,
    IErrorHandler,
    ILoggerService,
} from './crosscutting/common';
import { appFiles } from './crosscutting/common/functions/app-files.function';
import { captureConsole } from './crosscutting/common/functions/capture-console.function';
import { databaseModule } from './crosscutting/database';
import { healthCheckModule, HealthCheckTokens, IHealthCheckController } from './crosscutting/health-check';
import { metricsModule, MetricsTokens } from './crosscutting/metrics';
import { importsModule, ImportsTokens } from './imports';
import { installersModule, InstallersTokens } from './installers';
import { listsModule, ListsTokens } from './lists';
import { musicModule, MusicTokens } from './music';
import { outsideModule } from './outside';
import { peopleModule, PeopleTokens } from './people';
import { sharingModule, SharingTokens } from './sharing';
import { startBackground } from './start-background.function';
import { stateModule } from './state';
import { tasteModule, TasteTokens } from './taste';
import { uploadsModule, UploadsTokens } from './uploads';
import { vitralModule } from './vitral';

const browserDistFolder = join(import.meta.dirname, '../browser');

const angularApp = new AngularNodeAppEngine();

const appContainer = new Container();
appContainer.load(
    accessModule,
    authModule,
    catalogModule,
    commonModule,
    databaseModule,
    healthCheckModule,
    importsModule,
    installersModule,
    listsModule,
    metricsModule,
    musicModule,
    outsideModule,
    peopleModule,
    sharingModule,
    stateModule,
    tasteModule,
    uploadsModule,
    vitralModule,
);

const environment = appContainer.get<IEnvironmentService>(CommonTokens.IEnvironmentService);
const logger = appContainer.get<ILoggerService>(CommonTokens.ILoggerService);
const errorHandler = appContainer.get<IErrorHandler>(CommonTokens.IErrorHandler);
const requestId = appContainer.get<IHTTPMiddleware>(CommonTokens.IRequestId);
const measure = appContainer.get<IHTTPMiddleware>(MetricsTokens.IMeasure);
const audit = appContainer.get<IHTTPMiddleware>(AuthTokens.IAudit);
const cors = appContainer.get<IHTTPMiddleware>(CommonTokens.ICORS);
const securityHeaders = appContainer.get<IHTTPMiddleware>(CommonTokens.ISecurityHeaders);
const validateOrigin = appContainer.get<IHTTPMiddleware>(CommonTokens.IValidateOrigin);
const language = appContainer.get<IHTTPMiddleware>(CommonTokens.ILanguage);

const healthCheckController = appContainer.get<IHealthCheckController>(HealthCheckTokens.IHealthCheckController);

const server = new HTTPServer(Number(environment.serverPort));

server.middleware.add(requestId);
server.middleware.add(measure);
server.middleware.add(securityHeaders);
server.middleware.add(cors);
server.middleware.add(language);

const api: IHTTPController = {
    path: '/api',
    middlewares: { before: [audit, validateOrigin] },
    routes: [],
    subControllers: [
        AuthTokens.IMeController,
        AuthTokens.IKeysController,
        MusicTokens.IAlbumsController,
        MusicTokens.ICoversController,
        MusicTokens.IMusicController,
        TasteTokens.ITasteController,
        ListsTokens.IListsController,
        CatalogTokens.IViewsController,
        CatalogTokens.ICatalogController,
        UploadsTokens.IUploadsController,
        UploadsTokens.IConnectionsController,
        ImportsTokens.IImportsController,
        SharingTokens.ISharingController,
        PeopleTokens.IAccessController,
        InstallersTokens.IInstallersController,
    ].map((token) => appContainer.get<IHTTPController>(token)),
};

const controllers = [healthCheckController, appContainer.get<IHTTPController>(AuthTokens.IAuthController), api];

controllers.forEach((controller) => server.controller.add(controller));

/** Neither a route of the API that does not exist is a screen */
server.app.use('/api', (_request, response) => void new NotFoundHTTPResponse('Route not found').reply(response));

/** What `sw.js` keeps to open without network. They do not change while this runs */
const files = appFiles(browserDistFolder);

server.app.get('/app.json', (_request, response, next) => {
    if (files) {
        response.setHeader('Cache-Control', 'no-store').json(files);
    } else {
        next();
    }
});

/**
 * Serve static files from /browser
 */
server.app.use(
    express.static(browserDistFolder, {
        maxAge: '1y',
        index: false,
        redirect: false,
        // The only ones that change without changing their name
        setHeaders: (response, path) =>
            /(sw\.js|relay\.wasm|\.webmanifest|index\.csr\.html)$/.test(path) && response.setHeader('Cache-Control', 'no-cache'),
    }),
);

/**
 * Handle all other requests by rendering the Angular application.
 */
server.app.use((req, res, next) => {
    angularApp
        .handle(req)
        .then((response) => (response ? writeResponseToNodeResponse(response, res) : next()))
        .catch(next);
});

/** Whatever failed above */
server.app.use(errorHandler.handle.bind(errorHandler));

/**
 * Start the server if this module is the main entry point, or it is ran via PM2.
 * The server listens on the port defined by the `SERVER_PORT` environment variable, or defaults to 4500.
 */
if (isMainModule(import.meta.url) || process.env['pm_id']) {
    captureConsole(logger);

    try {
        const stop = await startBackground(appContainer);
        await server.start();
        logger.info('Server listening', { port: server.port });

        ['SIGTERM', 'SIGINT'].forEach((signal) => process.once(signal, () => void stop().then(() => process.exit(0))));
    } catch (error) {
        logger.error('Server can not start', { error });
        // Angular takes what nobody catches, and the process would stay there without doing anything
        process.exit(1);
    }
}

/** In development this module is loaded again with every change: the one before has to leave the port */
const development = globalThis as { stopSurco?: Promise<() => Promise<void>> };
let ready: Promise<unknown> | undefined;

/**
 * Request handler used by the Angular CLI (for dev-server and during build) or Firebase Cloud Functions.
 */
export const reqHandler = createNodeRequestHandler(async (request, response, next) => {
    ready ??= development.stopSurco = Promise.resolve(development.stopSurco)
        .then((stop) => stop?.())
        .then(() => startBackground(appContainer));
    await ready;
    server.app(request as express.Request, response as express.Response, next);
});
