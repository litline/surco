import { Cancion, PARTE, guardada, largo, leer } from './comun';
const sw = self as unknown as ServiceWorkerGlobalScope;
const SHELL = ['/', '/pagina.js', '/almacen.js'];
/** Bytes por respuesta: el navegador pide el resto. Así ninguna respuesta depende de que el worker viva mucho */
const TOPE = 1024 * 1024;
const nacido = Date.now();
sw.addEventListener('install', (e) => e.waitUntil(caches.open('app').then((c) => c.addAll(SHELL)).then(() => sw.skipWaiting())));
sw.addEventListener('activate', (e) => e.waitUntil(sw.clients.claim()));
sw.addEventListener('message', (e) => e.ports[0]?.postMessage(nacido));

function pedirPagina(cliente: Client, id: string, n: number) {
    return new Promise<Uint8Array<ArrayBuffer>>((y, no) => {
        const { port1, port2 } = new MessageChannel();
        port1.onmessage = ({ data }) => (data.error ? no(new Error(data.error)) : y(data.bytes));
        cliente.postMessage({ id, n }, [port2]);
    });
}
async function audio(request: Request, clientId: string, id: string, abierto: boolean) {
    const c = await leer<Cancion>('canciones', id);
    if (!c) return new Response(null, { status: 404 });
    const [, a, b] = /bytes=(\d+)-(\d*)/.exec(request.headers.get('range') ?? 'bytes=0-') ?? [];
    const desde = +a;
    if (desde >= c.size) return new Response(null, { status: 416, headers: { 'content-range': `bytes */${c.size}` } });
    let hasta = b ? Math.min(+b, c.size - 1) : c.size - 1;
    if (!abierto) hasta = Math.min(hasta, (Math.floor(desde / PARTE) * PARTE) + TOPE - 1);
    let n = Math.floor(desde / PARTE);
    const body = new ReadableStream({
        async pull(control) {
            try {
                const inicio = n * PARTE;
                let bytes = await guardada(id, n, c.size).catch(() => undefined);
                if (!bytes) {
                    const cliente = await sw.clients.get(clientId);
                    if (!cliente) throw new Error('no hay página');
                    bytes = await pedirPagina(cliente, id, n);
                }
                control.enqueue(bytes.subarray(Math.max(0, desde - inicio), Math.min(bytes.length, hasta + 1 - inicio)));
                n++;
                if (n * PARTE > hasta) control.close();
            } catch (e) { control.error(e); }
        },
    }, { highWaterMark: 0 });
    return new Response(body, { status: 206, headers: { 'content-type': c.type, 'accept-ranges': 'bytes', 'content-length': String(hasta - desde + 1), 'content-range': `bytes ${desde}-${hasta}/${c.size}`, 'cache-control': 'no-store' } });
}
sw.addEventListener('fetch', (e) => {
    const url = new URL(e.request.url);
    if (url.pathname.startsWith('/audio/')) e.respondWith(audio(e.request, e.clientId, decodeURIComponent(url.pathname.slice(7)), url.searchParams.has('abierto')));
    else if (SHELL.includes(url.pathname)) e.respondWith(fetch(e.request).catch(async () => (await caches.match(url.pathname))!));
});
void largo;
