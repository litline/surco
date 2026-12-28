// node tmp/navegadores.mjs chrome|firefox : lo prueba todo en un navegador de verdad, con un perfil de usar y tirar
import { spawn } from 'node:child_process';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
const cual = process.argv[2] as 'chrome' | 'firefox';
const web = (cual === 'chrome' ? 4401 : 4402) + +(process.env.MAS ?? 0), dbg = web + 5000, perfil = resolve(`tmp/perfil-${cual}-${web}`);
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
const servir = () => spawn('node', ['tmp/servidor.mjs'], { env: { ...process.env, PORT: String(web), MBPS: process.env.MBPS ?? '0' }, stdio: ['ignore', 'ignore', 'inherit'] });
rmSync(perfil, { recursive: true, force: true }); mkdirSync(perfil, { recursive: true });
let servidor = servir();
if (cual === 'firefox') writeFileSync(`${perfil}/user.js`, Object.entries({ 'media.autoplay.default': 0, 'media.volume_scale': '0.0', 'dom.serviceWorkers.idle_timeout': 1000, 'dom.serviceWorkers.idle_extended_timeout': 1000, 'browser.shell.checkDefaultBrowser': false, 'datareporting.policy.dataSubmissionEnabled': false, 'app.normandy.enabled': false }).map(([k, v]) => `user_pref(${JSON.stringify(k)}, ${JSON.stringify(v)});`).join('\n'));
const navegador = cual === 'chrome'
    ? spawn('google-chrome', ['--headless=new', '--mute-audio', ...(process.env.ORIGEN ? [`--unsafely-treat-insecure-origin-as-secure=http://${process.env.ORIGEN}:${web}`] : []), '--autoplay-policy=no-user-gesture-required', '--no-first-run', `--user-data-dir=${perfil}`, `--remote-debugging-port=${dbg}`, 'about:blank'], { stdio: 'ignore' })
    : spawn('firefox', ['--headless', '--no-remote', '--profile', perfil, `--remote-debugging-port=${dbg}`, 'about:blank'], { stdio: 'ignore' });

let ws!: WebSocket; let id = 0; const esperan = new Map<number, { y(v: any): void; no(e: Error): void }>();
const manda = (method: string, params: object = {}) => new Promise<any>((y, no) => { esperan.set(++id, { y, no }); ws.send(JSON.stringify({ id, method, params })); });
async function conecta() {
    for (let i = 0; i < 100; i++) {
        try {
            const url = cual === 'chrome' ? (await (await fetch(`http://127.0.0.1:${dbg}/json`)).json() as any[]).find((t) => t.type === 'page').webSocketDebuggerUrl : `ws://127.0.0.1:${dbg}/session`;
            await new Promise<void>((y, no) => { ws = new WebSocket(url); ws.onopen = () => y(); ws.onerror = () => no(new Error('no')); });
            break;
        } catch { await espera(200); }
    }
    ws.onmessage = ({ data }) => { const m = JSON.parse(String(data)); const e = esperan.get(m.id); if (!e) return; esperan.delete(m.id); m.error ? e.no(new Error(JSON.stringify(m.error) + (m.message ?? ''))) : e.y(m.result); };
}
let contexto = '';
const evalua = async (codigo: string): Promise<any> => {
    const expr = `(async () => JSON.stringify(await (${codigo})) ?? 'null')().catch((e) => JSON.stringify({ FALLO: String(e) }))`;
    if (cual === 'chrome') { const r = await manda('Runtime.evaluate', { expression: expr, awaitPromise: true, userGesture: true }); return JSON.parse(r.result.value ?? JSON.stringify({ FALLO: JSON.stringify(r) })); }
    const r = await manda('script.evaluate', { expression: expr, awaitPromise: true, userActivation: true, target: { context: contexto } }); return JSON.parse(r.result?.value ?? JSON.stringify({ FALLO: JSON.stringify(r) }));
};
const ir = async () => { const url = process.env.ORIGEN ? `http://${process.env.ORIGEN}:${web}/` : `http://localhost:${web}/`; if (cual === 'chrome') { await manda('Page.navigate', { url }); await espera(800); } else await manda('browsingContext.navigate', { context: contexto, url, wait: 'complete' }); for (let i = 0; i < 40 && !(await evalua('!!window.prueba').catch(() => false)); i++) await espera(200); };
const di = (que: string, v: unknown) => console.log(`[${cual}] ${que}:`, JSON.stringify(v));
const corte = setTimeout(() => { console.log(`[${cual}] SE ACABÓ EL TIEMPO`); fin(1); }, 110_000);
const fin = async (codigo: number) => { servidor.kill(); await Promise.race([manda(cual === 'chrome' ? 'Browser.close' : 'browser.close').catch(() => {}), espera(3000)]); try { navegador.kill(); } catch { /* snap */ } clearTimeout(corte); setTimeout(() => { rmSync(perfil, { recursive: true, force: true }); process.exit(codigo); }, 1500); };
try {
    await conecta();
    if (cual === 'chrome') { await manda('Page.enable'); await manda('ServiceWorker.enable').catch(() => {}); }
    else { await manda('session.new', { capabilities: {} }); contexto = (await manda('browsingContext.getTree')).contexts[0].context; }
    await ir(); di('canciones', await evalua('prueba.listo()'));
    const nacido = `new Promise((y) => { const c = new MessageChannel(); c.port1.onmessage = (e) => y(e.data); navigator.serviceWorker.controller.postMessage(0, [c.port2]); })`;
    if (process.env.VALIDEZ) { di('lista', await evalua('prueba.lista(4)')); await fin(0); await espera(9000); }
    if (process.env.FLAC) { for (const f of ['11.flac', '04-tono.mp3', '14.m4a']) { di(f, await evalua(`prueba.sonar('${f}')`)); for (const a of [150, 95, 20]) di(`${f} salto`, await evalua(`prueba.saltar('${f}', ${a})`)); await espera(1500); } await fin(0); await espera(9000); }
    if (process.env.MBPS) {
        di('primera parte de 256 KiB', await evalua(`prueba.parteSola('02-tono.mp3', 262144)`)); di('la canción en una parte de 16 MiB', await evalua(`prueba.parteSola('02-tono.mp3', 16777216)`));
        await espera(1500);
        di('flac', await evalua(`prueba.sonar('11.flac')`)); di('salto lejos', await evalua(`prueba.saltar('11.flac', 150)`)); di('mp3', await evalua(`prueba.sonar('04-tono.mp3')`)); di('mp3 salto lejos', await evalua(`prueba.saltar('04-tono.mp3', 150)`)); await evalua(`prueba.sonar('11.flac')`); di('sigue', await evalua(`prueba.seguir('11.flac', 8)`));
        if (cual === 'chrome') { di('respuesta sin tope', await evalua(`prueba.sonar('15.wav', true)`)); await manda('ServiceWorker.stopAllWorkers'); await evalua('prueba.quitarMemoria()'); di('sin tope, tras matar el worker', await evalua(`prueba.seguir('15.wav', 25)`)); }
        await fin(0); await espera(9000);
    }
    di('en frío', await evalua(`prueba.sonar('01-tono.mp3')`));
    di('saltar', await evalua(`prueba.saltar('01-tono.mp3', 125)`)); di('volver', await evalua(`prueba.saltar('01-tono.mp3', 62)`));
    for (const f of ['11.flac', '12.opus', '13.ogg', '14.m4a', '15.wav', '16.m4a']) { di(f, await evalua(`prueba.sonar('${f}')`)); di(f + ' salto', await evalua(`prueba.saltar('${f}', 45)`)); }
    const antes = await evalua(nacido);
    di('flac', await evalua(`prueba.sonar('11.flac')`));
    if (cual === 'chrome') for (let i = 0; i < 3; i++) { await manda('ServiceWorker.stopAllWorkers'); await espera(700); }
    else await espera(3000);
    await evalua('prueba.quitarMemoria()');
    di('sigue tras matar el worker', await evalua(`prueba.seguir('11.flac', 12)`)); di('salta tras matarlo', await evalua(`prueba.saltar('11.flac', 150)`)); di('es otro worker', (await evalua(nacido)) !== antes);
    di('descarga', await evalua(`prueba.descargar('02-tono.mp3')`)); di('cifrado', await evalua(`prueba.comprobarCifrado('02-tono.mp3')`));
    servidor.kill(); await espera(700);
    di('hay servidor', await fetch(`http://localhost:${web}/`).then(() => true, () => false));
    await ir(); di('sin red, canciones', await evalua('prueba.listo()'));
    di('sin red', await evalua(`prueba.sonar('02-tono.mp3')`)); di('sin red, salto', await evalua(`prueba.saltar('02-tono.mp3', 133)`));
    di('sin red, no descargada', await evalua(`Promise.race([prueba.sonar('03-tono.mp3'), prueba.espera(4000).then(() => 'no suena')])`));
    fin(0);
} catch (e) { console.log(`[${cual}] ERROR`, String(e)); fin(1); }
