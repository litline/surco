import { RtcConnection } from '@vitral/transfer/browser/rtc-connection.class';
import { ConnectionLostError, PartError } from '@vitral/transfer/browser/errors';
import { Cancion, EXTRA, PARTE, cifrar, clave, guardada, largo, leer, poner, todas } from './comun';

const audio = document.querySelector('audio')!;
const t0 = Date.now();
const registro: object[] = [];
let sinEnviar: object[] = [];
export const anota = (que: string, datos: object = {}) => {
    const linea = { t: new Date().toISOString(), que, oculta: document.hidden, ...datos };
    registro.push(linea); sinEnviar.push(linea);
    const p = document.querySelector('pre')!; p.textContent = `${((Date.now() - t0) / 1000).toFixed(1)} ${que} ${JSON.stringify(datos)}\n` + p.textContent!.slice(0, 6000);
};
const enviar = async () => { if (!sinEnviar.length) return; const va = sinEnviar; sinEnviar = []; try { await fetch('/api/registro', { method: 'POST', body: va.map((l) => JSON.stringify(l)).join('\n') }); } catch { sinEnviar = [...va, ...sinEnviar]; } };
setInterval(enviar, 5000);

// --- partes por WebRTC: 4 conexiones, y lo que se oye va antes que lo adelantado
const CONEXIONES = 4;
interface Encargo { id: string; n: number; urgente: boolean; y(b: Uint8Array<ArrayBuffer>): void; no(e: unknown): void; promesa?: Promise<Uint8Array<ArrayBuffer>>; intentos: number }
const cola: Encargo[] = []; const enMarcha = new Map<string, Encargo>(); const permisos = new Map<string, Promise<string>>();
const memoria = new Map<string, Uint8Array<ArrayBuffer>>();
let conexiones = 0; const libres: RtcConnection[] = [];
let tamParte = PARTE; const pedidas: string[] = [];
let canciones: Cancion[] = [];
const una = (id: string) => canciones.find((c) => c.id === id)!;
const permiso = (id: string) => { let p = permisos.get(id); if (!p) { p = fetch(`/api/permiso?id=${encodeURIComponent(id)}&parte=${tamParte}`, { signal: AbortSignal.timeout(10000) }).then(async (r) => { if (!r.ok) throw new Error('permiso ' + r.status); return (await r.json()).token as string; }); permisos.set(id, p); p.catch(() => permisos.delete(id)); } return p; };
const abrir = () => RtcConnection.open([], async (sdp) => { const r = await fetch('/api/conectar', { method: 'POST', body: sdp, signal: AbortSignal.timeout(10000) }); if (!r.ok) throw new Error('conectar ' + r.status); return (await r.json()).sdp; });
async function mover() {
    if (!cola.length) return;
    let c = libres.pop();
    if (!c) {
        if (conexiones >= CONEXIONES) return;
        conexiones++;
        try { c = await abrir(); } catch (e) { conexiones--; anota('no conecta', { error: String(e) }); if (!conexiones) { setTimeout(mover, 1000); cola.filter((x) => ++x.intentos > 8).forEach((x) => { cola.splice(cola.indexOf(x), 1); enMarcha.delete(`${x.id}:${x.n}`); x.no(e); }); } return; }
    }
    const i = Math.max(0, cola.findIndex((x) => x.urgente)); const [x] = cola.splice(i, 1);
    if (!x) { libres.push(c); return; }
    void mover();
    try {
        const size = una(x.id).size;
        const bytes = await c.get({ token: await permiso(x.id), part: x.n, onBytes: () => {} }, largo(size, x.n, tamParte));
        pedidas.push(`${x.id}:${x.n}`); enMarcha.delete(`${x.id}:${x.n}`); x.y(bytes); libres.push(c);
    } catch (e) {
        if (e instanceof ConnectionLostError) { conexiones--; anota('conexión perdida'); } else libres.push(c);
        if (e instanceof PartError && e.code === 'FORBIDDEN') { permisos.delete(x.id); anota('permiso renovado'); }
        if (++x.intentos > 5) { enMarcha.delete(`${x.id}:${x.n}`); x.no(e); } else cola.unshift(x);
    }
    void mover();
}
function parte(id: string, n: number, urgente: boolean) {
    const k = `${id}:${n}`; const m = memoria.get(k); if (m) return Promise.resolve(m);
    // Un salto: lo adelantado que aún no ha empezado ya no hace falta
    if (urgente && !nueva) for (const x of cola.filter((x) => !x.urgente && (x.id !== id ? x.n > 3 : x.n < n || x.n > n + adelanto))) { cola.splice(cola.indexOf(x), 1); enMarcha.delete(`${x.id}:${x.n}`); x.no(new Error('ya no')); }
    const ya = enMarcha.get(k); if (ya) { ya.urgente ||= urgente; return ya.promesa!; }
    const e = { id, n, urgente, intentos: 0 } as Encargo;
    e.promesa = new Promise<Uint8Array<ArrayBuffer>>((y, no) => { e.y = y; e.no = no; }).then((b) => { memoria.set(k, b); if (memoria.size > (40 << 20) / PARTE) memoria.delete(memoria.keys().next().value!); return b; });
    enMarcha.set(k, e); cola.push(e); void mover(); return e.promesa;
}
let guardar = false;
let nueva = false;
const escritor = new Worker('/almacen.js');
const escribir = (m: object) => new Promise<void>((y, no) => { const { port1, port2 } = new MessageChannel(); port1.onmessage = ({ data }) => (data ? no(new Error(data)) : y()); escritor.postMessage(m, [port2]); });
async function guardaParte(id: string, n: number, bytes: Uint8Array<ArrayBuffer>) {
    if (await leer('partes', `${id}:${n}`)) return;
    const { size } = una(id); const total = size + Math.ceil(size / PARTE) * EXTRA;
    await escribir({ id, desde: n * (PARTE + EXTRA), bytes: await cifrar(id, n, bytes), total });
    await poner('partes', `${id}:${n}`, 1);
}
const adelanto = (2048 * 1024) / PARTE;
let anterior = '', seguidas = 0;
navigator.serviceWorker.addEventListener('message', async ({ data: { id, n }, ports: [p] }) => {
    try {
        // Tras un salto el navegador tantea varios puntos: solo se adelanta cuando lee seguido
        seguidas = anterior === `${id}:${n - 1}` ? seguidas + 1 : 0; const seguido = n < 3 || seguidas > 1; anterior = `${id}:${n}`;
        const bytes = await parte(id, n, true); p.postMessage({ bytes });
        const total = Math.ceil(una(id).size / PARTE);
        if (seguido && !nueva) for (let k = n + 1; k < Math.min(total, n + 1 + adelanto); k++) parte(id, k, false).catch(() => {});
        if (guardar) await guardaParte(id, n, bytes);
        // la siguiente, cuando la actual ya está entera
        if (lista && n + adelanto >= total) { const s = lista[lista.indexOf(id) + 1]; if (s) for (let k = 0; k < Math.min(4, Math.ceil(una(s).size / PARTE)); k++) parte(s, k, false).catch(() => {}); }
    } catch (e) { p.postMessage({ error: String(e) }); }
});

// --- reproductor y prueba del móvil
let lista: string[] | undefined;
const poneCancion = (id: string) => {
    audio.src = `/audio/${encodeURIComponent(id)}`; anota('pone', { id });
    if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title: id, artist: 'Prueba de Surco', album: 'Fase 0' });
        navigator.mediaSession.setActionHandler('nexttrack', () => salta(1)); navigator.mediaSession.setActionHandler('previoustrack', () => salta(-1));
    }
    return audio.play().catch((e) => anota('no suena', { error: String(e) }));
};
const salta = (d: number) => { const s = lista?.[lista.indexOf(decodeURIComponent(audio.src.split('/audio/')[1])) + d]; if (s) void poneCancion(s); else anota('FIN DE LA LISTA'); };
audio.addEventListener('ended', () => { anota('termina', { segundos: Math.round(audio.currentTime) }); if (lista) salta(1); });
(['playing', 'waiting', 'stalled', 'pause'] as const).forEach((q) => audio.addEventListener(q, () => anota(q, { en: +audio.currentTime.toFixed(1) })));
audio.addEventListener('error', () => anota('ERROR', { codigo: audio.error?.code, texto: audio.error?.message }));
document.addEventListener('visibilitychange', () => anota(document.hidden ? 'pantalla oculta' : 'pantalla visible'));

let analizador: AnalyserNode | undefined; let ctx: AudioContext | undefined;
const espera = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Qué nota se oye de verdad */
async function tono() {
    if (!ctx) { ctx = new AudioContext(); analizador = ctx.createAnalyser(); analizador.fftSize = 32768; analizador.smoothingTimeConstant = 0; const s = ctx.createMediaElementSource(audio); s.connect(analizador); s.connect(ctx.destination); }
    await ctx.resume(); await espera(1100);
    const d = new Float32Array(analizador!.frequencyBinCount); analizador!.getFloatFrequencyData(d);
    let m = 0; d.forEach((v, i) => { if (v > d[m]) m = i; });
    return { hz: Math.round((m * ctx.sampleRate) / 32768), en: +audio.currentTime.toFixed(1), db: Math.round(d[m]) };
}
const evento = (q: string, ms = 20000) => new Promise<void>((y, no) => { const t = setTimeout(() => no(new Error(`sin ${q} en ${ms} ms: ${audio.error?.message ?? audio.readyState}`)), ms); audio.addEventListener(q, () => { clearTimeout(t); y(); }, { once: true }); });
const espeHz = (id: string, s: number) => 400 + 37 * +(id.match(/^\d+/)?.[0] ?? 0) + 50 * Math.floor(s / 10);
const bien = (id: string, t: { hz: number; en: number }) => Math.abs(t.hz - espeHz(id, t.en)) < 4 || Math.abs(t.hz - espeHz(id, t.en - 1)) < 4;

const listo = (async () => {
    if (!navigator.serviceWorker) { document.querySelector('p')!.textContent = 'Este navegador no deja usar service workers aquí (hace falta HTTPS o la marca de Chrome)'; throw new Error('sin sw'); }
    await navigator.serviceWorker.register('/sw.js'); await navigator.serviceWorker.ready;
    if (!navigator.serviceWorker.controller) await new Promise((r) => navigator.serviceWorker.addEventListener('controllerchange', r, { once: true }));
    try { canciones = await (await fetch('/api/canciones')).json(); for (const c of canciones) await poner('canciones', c.id, c); }
    catch { canciones = await todas<Cancion>('canciones'); }
    await clave();
    return canciones.length;
})();

Object.assign(window, { prueba: {
    listo: () => listo, registro: () => registro, canciones: () => canciones, espera,
    async sonar(id: string, abierto = false) { memoria.clear(); const de = pedidas.length; const t = performance.now(); audio.src = `/audio/${encodeURIComponent(id)}${abierto ? '?abierto' : ''}`; const e = evento('playing'); await audio.play(); await e; const ms = Math.round(performance.now() - t); const o = await tono(); return { id, ms, ...o, bien: bien(id, o), partes: pedidas.length - de }; },
    async saltar(id: string, s: number) { const de = pedidas.length; const t = performance.now(); const e = evento('seeked'); audio.currentTime = s; await e; const ms = Math.round(performance.now() - t); const inm = pedidas.slice(de).map((p) => +p.split(':')[1]); const o = await tono(); return { a: s, ms, ...o, bien: bien(id, o), partes: inm.length, primera: Math.min(...inm), total: Math.ceil(una(id).size / PARTE) }; },
    async seguir(id: string, s: number) { const de = audio.currentTime; const cortes = registro.filter((r: any) => r.que === 'waiting').length; await espera(s * 1000); const o = await tono(); return { avanza: +(audio.currentTime - de).toFixed(1), cortes: registro.filter((r: any) => r.que === 'waiting').length - cortes, bien: bien(id, o) }; },
    async parteSola(id: string, tam: number) { tamParte = tam; permisos.clear(); memoria.clear(); await parte(id, 1, true).catch(() => {}); memoria.clear(); enMarcha.clear(); const t = performance.now(); await parte(id, 0, true); const ms = Math.round(performance.now() - t); tamParte = PARTE; permisos.clear(); memoria.clear(); return { tam, ms }; },
    async descargar(id: string) { const t = performance.now(); const { size } = una(id); await Promise.all(Array.from({ length: Math.ceil(size / PARTE) }, async (_, n) => guardaParte(id, n, await parte(id, n, false)))); return { MB: +(size / 1e6).toFixed(1), ms: Math.round(performance.now() - t) }; },
    async comprobarCifrado(id: string) {
        const { size } = una(id); const raiz = await navigator.storage.getDirectory(); const h = await raiz.getFileHandle(encodeURIComponent(id));
        const crudo = new Uint8Array(await (await h.getFile()).arrayBuffer()); const claro = (await guardada(id, 3, size))!; const buscado = claro.subarray(1000, 1016);
        const esta = (en: Uint8Array) => { for (let i = 0; i <= en.length - 16; i++) { let k = 0; while (k < 16 && en[i + k] === buscado[k]) k++; if (k === 16) return true; } return false; };
        const exporta = await crypto.subtle.exportKey('raw', await clave()).then(() => 'SE EXPORTA', (e) => e.name);
        // cambiar la parte 2 por la 3 tiene que notarse
        const s = PARTE + EXTRA; const dos = crudo.slice(2 * s, 3 * s); await escribir({ id, desde: 2 * s, bytes: crudo.slice(3 * s, 4 * s), total: crudo.length });
        const cambiada = await guardada(id, 2, size).then(() => 'NO SE NOTA', (e) => e.name); await escribir({ id, desde: 2 * s, bytes: dos, total: crudo.length });
        const devuelta = await guardada(id, 2, size).then((b) => b!.length === PARTE);
        return { textoEnClaroEnElFichero: esta(crudo), loEncuentraSiEstaEnClaro: esta(claro), exporta, cambiada, devuelta };
    },
    async lista(cuantas: number) { document.querySelector<HTMLButtonElement>('nav button')!.click(); for (let i = 0; i < cuantas; i++) { await evento('playing'); await espera(3200); const e = evento('ended'); audio.currentTime = 177; await e; } await evento('playing'); const l = registro as any[]; return l.flatMap((x, i) => x.que === 'termina' ? [{ hueco: +new Date(l.slice(i).find((y) => y.que === 'playing').t) - +new Date(x.t) }] : []).concat({ renovados: l.filter((x) => x.que === 'permiso renovado').length, errores: l.filter((x) => x.que === 'ERROR').length } as any); },
    orden: () => pedidas.join(' ').replaceAll('.flac', ''),
    quitarMemoria: () => memoria.clear(),
} });

// --- prueba nueva: dos canciones enteras por delante, y la siguiente arranca antes de que acabe la actual
const SOLAPE = 0.6;
const dos = [new Audio(), new Audio()];
let turno = 0, cancion = 0, ids: string[] = [];
const enteras = new Map<string, Promise<void>>();
/** Entera y en memoria. No se rinde: la red puede volver */
const entera = (id: string) => {
    let p = enteras.get(id);
    if (!p) {
        const t = Date.now(); let fallos = 0;
        p = Promise.all(Array.from({ length: Math.ceil(una(id).size / PARTE) }, async (_, n) => {
            for (;;) try { await parte(id, n, false); return; } catch (e) { if (!fallos++) anota('sin red', { id, error: String(e) }); await espera(1500); }
        })).then(() => anota('entera', { id, ms: Date.now() - t, fallos }));
        enteras.set(id, p);
    }
    return p;
};
async function adelanta() { for (let k = cancion; k <= cancion + 2; k++) if (ids[k]) await entera(ids[k]); }
const suena = () => dos[turno];
function empieza(n: number, como: string) {
    if (!ids[n]) { anota('FIN DE LA LISTA'); return; }
    cancion = n; turno = n % 2; const el = suena(); const url = `/audio/${encodeURIComponent(ids[n])}`;
    if (!el.src.endsWith(url)) el.src = url;
    navigator.mediaSession.metadata = new MediaMetadata({ title: ids[n], artist: 'Prueba de Surco', album: 'Fase 0' });
    anota('pone', { id: ids[n], como }); el.play().catch((e) => anota('no suena', { error: String(e) })); void adelanta();
}
dos.forEach((el, k) => {
    el.preload = 'auto';
    (['playing', 'waiting', 'stalled', 'pause'] as const).forEach((q) => el.addEventListener(q, () => anota(q, { en: +el.currentTime.toFixed(1), id: ids[k === turno ? cancion : cancion + 1] })));
    el.addEventListener('error', () => anota('ERROR', { codigo: el.error?.code, texto: el.error?.message }));
    el.addEventListener('timeupdate', () => {
        const queda = el.duration - el.currentTime; const s = ids[cancion + 1];
        if (el !== suena() || !s) return;
        const url = `/audio/${encodeURIComponent(s)}`; const otro = dos[1 - turno];
        if (queda < 20 && !otro.src.endsWith(url)) { otro.src = url; otro.load(); }
        if (queda < SOLAPE) empieza(cancion + 1, 'solapada');
    });
    el.addEventListener('ended', () => { anota('termina', { segundos: Math.round(el.currentTime) }); if (el === suena()) empieza(cancion + 1, 'tras acabar'); });
});
// Si la página se congela, el reloj da un salto
let latido = Date.now(); setInterval(() => { const d = Date.now() - latido; latido = Date.now(); if (d > 15000) anota('congelada', { s: Math.round(d / 1000) }); }, 5000);
['freeze', 'resume'].forEach((q) => document.addEventListener(q, () => anota(q))); ['online', 'offline'].forEach((q) => addEventListener(q, () => anota(q)));
async function pruebaNueva() {
    await listo; nueva = true; guardar = false; lista = undefined; audio.pause(); ids = canciones.map((c) => c.id).filter((i) => /^\d\d-/.test(i));
    navigator.mediaSession.setActionHandler('nexttrack', () => { suena().pause(); empieza(cancion + 1, 'botón'); }); navigator.mediaSession.setActionHandler('previoustrack', null);
    navigator.mediaSession.setActionHandler('play', () => void suena().play()); navigator.mediaSession.setActionHandler('pause', () => suena().pause());
    anota('EMPIEZA', { prueba: 'nueva', navegador: navigator.userAgent, canciones: ids.length }); empieza(0, 'primera');
}
Object.assign((window as any).prueba, { nueva: pruebaNueva, aSeg: (s: number) => { suena().currentTime = s; }, ahora: () => ({ id: ids[cancion], en: +suena().currentTime.toFixed(1), sonando: dos.map((d) => !d.paused) }) });

const boton = (texto: string, f: () => void) => { const b = document.createElement('button'); b.textContent = texto; b.onclick = f; document.querySelector('nav')!.append(b); };
boton('Prueba nueva', () => void pruebaNueva());
boton('Como antes', async () => { await listo; guardar = false; lista = canciones.map((c) => c.id).filter((i) => /^\d\d-/.test(i)); anota('EMPIEZA', { navegador: navigator.userAgent, canciones: lista.length }); void poneCancion(lista[0]); });
boton('Siguiente', () => salta(1));
boton('Pausa / seguir', () => (audio.paused ? audio.play() : audio.pause()));
listo.then((n) => anota('lista', { canciones: n }), (e) => anota('ERROR', { error: String(e) }));
