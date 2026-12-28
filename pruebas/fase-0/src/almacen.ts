// Escribe lo cifrado. Abre y cierra en cada parte, para que el service worker pueda leer
let ultima: Promise<unknown> = Promise.resolve();
addEventListener('message', ({ data: { id, desde, bytes, total }, ports: [p] }: MessageEvent) => {
    ultima = ultima.then(async () => {
        try {
            const raiz = await navigator.storage.getDirectory();
            const h = await ((await raiz.getFileHandle(encodeURIComponent(id), { create: true })) as any).createSyncAccessHandle();
            try {
                if (h.getSize() < total) h.truncate(total);
                if (h.getSize() < total || h.write(bytes, { at: desde }) !== bytes.length) throw new Error('sin sitio');
                h.flush();
            } finally { h.close(); }
            p.postMessage('');
        } catch (e) { p.postMessage(String(e)); }
    });
});
