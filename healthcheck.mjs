/** For the HEALTHCHECK of the image */
const response = await fetch(`http://localhost:${process.env.SERVER_PORT}/health-check`, {
    signal: AbortSignal.timeout(3000),
}).catch(() => undefined);

process.exit(response?.ok ? 0 : 1);
