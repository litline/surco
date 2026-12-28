// Prueba desechable. Hace de Surco y de API de Vitral, con el servicio de transferencias real de Vitral
import { createReadStream, readdirSync, statSync, appendFileSync, readFileSync } from 'node:fs';
import { open } from 'node:fs/promises';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { Peers } from '@vitral/transfer/service/peers.class';
import { signGrant } from '@vitral/transfer/protocol/grant-token.function';

const { PORT = '4400', HOST = '127.0.0.1', MBPS = '0', VALIDEZ = '300', RETRASO = '0', WEB = 'tmp' } = process.env;
const songs = 'tmp/canciones';
const types: Record<string, string> = { mp3: 'audio/mpeg', flac: 'audio/flac', opus: 'audio/ogg', ogg: 'audio/ogg', m4a: 'audio/mp4', wav: 'audio/wav' };
const user = 'app:surco:prueba';
const secret = randomUUID();
let free = 0, reads = 0;

const peers = new Peers({
    secret,
    blockIo: {
        async read(blob: string, offset: number, length: number) {
            const file = await open(`${songs}/${blob}`);
            const data = new Uint8Array(length);
            const { bytesRead } = await file.read(data, 0, length, offset);
            await file.close();
            if (bytesRead !== length) throw new Error('faltan bytes');
            reads++;
            if (+RETRASO) await new Promise((r) => setTimeout(r, +RETRASO));
            if (+MBPS) { // una línea lenta, compartida por todas las conexiones
                free = Math.max(free, Date.now()) + (length * 8) / (+MBPS * 1000);
                await new Promise((r) => setTimeout(r, free - Date.now()));
            }
            return data;
        },
        upload: () => Promise.reject(new Error('no')), delete: () => Promise.resolve(),
    } as never,
    store: () => Promise.resolve(undefined),
    onError: (error) => console.error('transferencia', error),
});

const body = async (request: AsyncIterable<Buffer>) => { let text = ''; for await (const chunk of request) text += chunk; return text; };
createServer(async (request, response) => {
    const url = new URL(request.url!, 'http://x');
    const json = (value: unknown, status = 200) => response.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(value));
    if (url.pathname === '/api/canciones') return json(readdirSync(songs).sort().map((id) => ({ id, size: statSync(`${songs}/${id}`).size, type: types[id.split('.').pop()!] })));
    if (url.pathname === '/api/conectar') { const sdp = await peers.accept({ id: randomUUID(), user, sdp: await body(request), stunUrls: [] }); return json({ sdp }, sdp ? 200 : 503); }
    if (url.pathname === '/api/permiso') {
        const id = url.searchParams.get('id')!;
        if (!readdirSync(songs).includes(id)) return json({}, 404);
        return json({ token: signGrant({ kind: 'download', user, blob: id, size: statSync(`${songs}/${id}`).size, partSize: +url.searchParams.get('parte')!, exp: Math.floor(Date.now() / 1000) + +VALIDEZ }, secret) });
    }
    if (url.pathname === '/api/registro') { appendFileSync('tmp/registro.jsonl', (await body(request)) + '\n'); return json({}); }
    if (url.pathname === '/api/lecturas') return json({ reads });
    const file = { '/': 'pagina.html', '/pagina.js': `${WEB}/pagina.js`, '/sw.js': `${WEB}/sw.js`, '/almacen.js': `${WEB}/almacen.js` }[url.pathname];
    if (!file) return response.writeHead(404).end();
    response.writeHead(200, { 'content-type': file.endsWith('html') ? 'text/html; charset=utf-8' : 'text/javascript', 'cache-control': 'no-store' });
    createReadStream(file).pipe(response);
}).listen(+PORT, HOST, () => console.log(`http://${HOST}:${PORT}`));
process.on('SIGTERM', () => { peers.close(); process.exit(0); });
