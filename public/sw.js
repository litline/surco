// @ts-check
/// <reference lib="webworker" />
/**
 * Gives the songs to the `<audio>` of the page. It asks for `/audio/<song>` as if it was a file, by pieces, and each
 * piece is asked to the page, which has the connection and what the device keeps. This keeps no music: the browser can
 * stop it at any moment.
 *
 * It also opens Surco without network: it keeps the files of the screens, which have nothing of anybody
 */
const worker = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

/** The app of Linux: WebKitGTK takes the end of an answer for the end of the song, and does not ask for the rest */
const WHOLE = /Linux.*AppleWebKit(?!.*Chrome)/.test(worker.navigator.userAgent);
/** Bytes of each answer: the browser asks for the rest. No answer needs this to live for long */
const MOST = WHOLE ? Infinity : 1024 * 1024;

/** The files of the screens. One cache for each version */
const APP = 'surco-app-';
/** The page without anybody inside. The browser finds out who is there, and works for any address */
const PAGE = '/index.csr.html';
/** Covers that the page keeps (kept-covers.class.ts) */
const COVERS = 'surco-covers';
/** ms that the server has to answer before opening with what is here */
const PATIENCE = 4000;

/** @typedef {{ bytes?: Uint8Array, size: number, type: string }} Piece What there is from a byte. Nothing after the end */

worker.addEventListener('install', () => void worker.skipWaiting());
worker.addEventListener('activate', (event) => event.waitUntil(worker.clients.claim()));

/**
 * @param {string} clientId
 * @param {string} song
 * @param {number} from
 * @returns {Promise<Piece>}
 */
async function ask(clientId, song, from) {
    const client = await worker.clients.get(clientId);

    if (!client) {
        throw new Error('The page is not there');
    }

    return new Promise((resolve, reject) => {
        const { port1, port2 } = new MessageChannel();

        port1.onmessage = ({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data));
        client.postMessage({ type: 'audio', song, from }, [port2]);
    });
}

/**
 * @param {Request} request
 * @param {string} clientId
 * @param {string} song
 */
async function answer(request, clientId, song) {
    const [, start, end] = /bytes=(\d+)-(\d*)/.exec(request.headers.get('range') ?? '') ?? [];
    let next = Number(start ?? 0);
    /** @type {Piece} */
    let piece;

    try {
        piece = await ask(clientId, song, next);
    } catch {
        return Response.error();
    }

    const { size, type } = piece;

    if (!piece.bytes) {
        return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
    }

    const from = next;
    const to = Math.min(end ? Number(end) : size - 1, size - 1, from + MOST - 1);
    const body = new ReadableStream(
        {
            async pull(controller) {
                try {
                    const { bytes } = piece.bytes ? piece : await ask(clientId, song, next);
                    const some = /** @type {Uint8Array} */ (bytes).subarray(0, to + 1 - next);

                    piece = { size, type };
                    next += some.length;
                    controller.enqueue(some);

                    if (next > to) {
                        controller.close();
                    }
                } catch (error) {
                    controller.error(error);
                }
            },
        },
        { highWaterMark: 0 },
    );

    // Who did not ask for a piece takes one for a song that can not be jumped
    const whole = start === undefined && to === size - 1;

    return new Response(body, {
        status: whole ? 200 : 206,
        headers: {
            'accept-ranges': 'bytes',
            'cache-control': 'no-store',
            'content-length': String(to - from + 1),
            ...(!whole && { 'content-range': `bytes ${from}-${to}/${size}` }),
            ...(type && { 'content-type': type }),
        },
    });
}

/** The names of the caches of the application, the last one first */
async function versions() {
    return (await caches.keys()).filter((name) => name.startsWith(APP)).reverse();
}

/** Brings the files of the version that the server has now. The one of before stays: a page may still be using it */
async function keepApp() {
    const response = await fetch('/app.json', { cache: 'no-store' });

    if (!response.ok) {
        return;
    }

    const { version, files } = /** @type {{ version: string, files: string[] }} */ (await response.json());
    const name = APP + version;
    const [last, ...others] = await versions();

    if (last === name) {
        return;
    }

    // One that was kept before last: it has to be the last one again
    await caches.delete(name);
    const cache = await caches.open(name);

    try {
        await cache.addAll([new Request(PAGE, { cache: 'reload', credentials: 'omit' }), ...files.map((file) => `/${file}`)]);
    } catch (error) {
        // All of them or nothing
        await caches.delete(name);
        throw error;
    }

    await Promise.all(others.map((other) => caches.delete(other)));
}

/** @param {Request | string} request */
async function fromApp(request) {
    for (const name of await versions()) {
        const response = await (await caches.open(name)).match(request);

        if (response) {
            return response;
        }
    }

    return undefined;
}

/**
 * The server opens the screens. When it does not answer, or it is down, they open here
 * @param {Request} request
 */
async function open(request) {
    const page = await fromApp(PAGE);

    if (!page) {
        return fetch(request);
    }

    const answer = fetch(request).catch(() => undefined);
    const response = await Promise.race([
        answer,
        new Promise((/** @type {(value: undefined) => void} */ resolve) => setTimeout(resolve, PATIENCE)),
    ]);

    // Also the redirections, which the browser follows by itself
    return response && response.status < 500 ? response : page;
}

/** @param {Request} request */
async function cover(request) {
    const response = await fetch(request).catch(() => undefined);

    if (response?.ok) {
        return response;
    }

    return (await (await caches.open(COVERS)).match(request)) ?? response ?? Response.error();
}

/** Never from here: who is there, what it can do, and what says which version there is */
const APART = /^\/(api|auth)\/|^\/(app\.json|health-check|sw\.js)$/;

worker.addEventListener('message', (event) => {
    if (event.data?.type === 'app') {
        // It will be tried again with the next page
        event.waitUntil(keepApp().catch(() => {}));
    }
});

worker.addEventListener('fetch', (event) => {
    const { request, clientId } = event;
    const { origin, pathname } = new URL(request.url);

    if (origin !== worker.location.origin || request.method !== 'GET') {
        return;
    }

    if (pathname.startsWith('/audio/')) {
        event.respondWith(answer(request, clientId, pathname.slice('/audio/'.length)));
    } else if (pathname.startsWith('/api/covers/')) {
        event.respondWith(cover(request));
    } else if (APART.test(pathname)) {
        return;
    } else if (request.mode === 'navigate') {
        event.respondWith(open(request));
    } else {
        event.respondWith(fromApp(request).then((response) => response ?? fetch(request)));
    }
});
