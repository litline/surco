// The page of Surco is the one of the server, so it always has the last version. Here, only what is seen until it
// answers. If it does not, it opens anyway once it has been open before: its worker has it (public/sw.js)
const TEXTS = navigator.language.startsWith('es')
    ? {
          opening: 'Abriendo Surco…',
          failed: 'No se puede conectar con Surco.',
          again: 'Reintentar',
          minimize: 'Minimizar',
          toggle_maximize: 'Maximizar',
          close: 'Cerrar la ventana',
      }
    : {
          opening: 'Opening Surco…',
          failed: 'Surco can not be reached.',
          again: 'Try again',
          minimize: 'Minimize',
          toggle_maximize: 'Maximize',
          close: 'Close window',
      };
const to = new URLSearchParams(location.search).get('to');
const text = document.getElementById('text');
const again = document.getElementById('again');
const { invoke } = window.__TAURI_INTERNALS__;

const KNOWN = 'surco-known';
const known = () => localStorage.getItem(KNOWN) === to;

async function open() {
    text.textContent = TEXTS.opening;
    again.hidden = true;
    document.body.classList.add('opening');

    try {
        await fetch(new URL('/health-check', to), {
            mode: 'no-cors',
            cache: 'no-store',
            signal: AbortSignal.timeout(known() ? 4000 : 15_000),
        });
        localStorage.setItem(KNOWN, to);
        location.replace(to);
    } catch {
        if (known()) {
            location.replace(to);
            return;
        }

        document.body.classList.remove('opening');
        text.textContent = TEXTS.failed;
        again.hidden = false;
    }
}

/** The bar of the window. Phones do not have one */
async function frame() {
    if (navigator.userAgent.includes('Android')) {
        return;
    }

    document.querySelectorAll('[data-does]').forEach((button) => {
        const { does } = button.dataset;

        button.ariaLabel = TEXTS[does];
        button.addEventListener('click', () => void invoke(`plugin:window|${does}`));
    });
    await invoke('frame');
    document.getElementById('bar').hidden = false;
}

document.documentElement.lang = navigator.language;
again.textContent = TEXTS.again;
again.addEventListener('click', open);
frame().catch(() => {});
void open();
