declare const KIB: number;
export const PARTE = KIB * 1024;
export const EXTRA = 28; // 12 del vector y 16 del sello de AES-GCM
export interface Cancion { id: string; size: number; type: string }
export const largo = (size: number, n: number, parte = PARTE) => Math.min(parte, size - n * parte);

const db = new Promise<IDBDatabase>((resolve, reject) => {
    const r = indexedDB.open('surco', 1);
    r.onupgradeneeded = () => ['canciones', 'partes', 'claves'].forEach((s) => r.result.createObjectStore(s));
    r.onsuccess = () => resolve(r.result); r.onerror = () => reject(r.error);
});
const pedir = <T>(r: IDBRequest<T>) => new Promise<T>((y, n) => { r.onsuccess = () => y(r.result); r.onerror = () => n(r.error); });
export const leer = async <T>(s: string, k: string) => pedir<T | undefined>((await db).transaction(s).objectStore(s).get(k));
export const todas = async <T>(s: string) => pedir<T[]>((await db).transaction(s).objectStore(s).getAll());
export const poner = async (s: string, k: string, v: unknown) => pedir((await db).transaction(s, 'readwrite').objectStore(s).put(v, k));

export async function clave(): Promise<CryptoKey> {
    const hay = await leer<CryptoKey>('claves', 'yo');
    if (hay) return hay;
    const nueva = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await poner('claves', 'yo', nueva);
    return nueva;
}
const atado = (id: string, n: number) => new TextEncoder().encode(`${id}:${n}`);
export async function cifrar(id: string, n: number, data: Uint8Array<ArrayBuffer>) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: atado(id, n) }, await clave(), data));
    const todo = new Uint8Array(12 + c.length); todo.set(iv); todo.set(c, 12);
    return todo;
}
export async function guardada(id: string, n: number, size: number): Promise<Uint8Array<ArrayBuffer> | undefined> {
    if (!(await leer('partes', `${id}:${n}`))) return undefined;
    const raiz = await navigator.storage.getDirectory();
    const f = await (await raiz.getFileHandle(encodeURIComponent(id))).getFile();
    const desde = n * (PARTE + EXTRA);
    const b = new Uint8Array(await f.slice(desde, desde + largo(size, n) + EXTRA).arrayBuffer());
    return new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: atado(id, n) }, await clave(), b.subarray(12)));
}
