// @ts-check
/// <reference lib="webworker" />
/**
 * Gives the songs to the `<audio>` of the page. It asks for `/audio/<song>` as if it was a file, by pieces, and each
 * piece is asked to the page, which has the connection. This keeps nothing: the browser can stop it at any moment
 */
const worker = /** @type {ServiceWorkerGlobalScope} */ (/** @type {unknown} */ (self));

/** Bytes of each answer: the browser asks for the rest. No answer needs this to live for long */
const MOST = 1024 * 1024;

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

    return new Response(body, {
        status: 206,
        headers: {
            'accept-ranges': 'bytes',
            'cache-control': 'no-store',
            'content-length': String(to - from + 1),
            'content-range': `bytes ${from}-${to}/${size}`,
            ...(type && { 'content-type': type }),
        },
    });
}

worker.addEventListener('fetch', (event) => {
    const { origin, pathname } = new URL(event.request.url);

    // Nothing else goes through here
    if (origin === worker.location.origin && pathname.startsWith('/audio/')) {
        event.respondWith(answer(event.request, event.clientId, pathname.slice('/audio/'.length)));
    }
});
