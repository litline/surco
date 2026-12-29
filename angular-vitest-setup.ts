import 'reflect-metadata';

import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { beforeEach, vi } from 'vitest';

registerLocaleData(localeEs);

// How long it takes depends on what else the machine is doing, and here nobody measures it. With the limits of Vitest (5
// seconds each test, and 1 each wait), the longest ones failed now and then
const PATIENCE = 15_000;
const { waitFor } = vi;

vi.setConfig({ testTimeout: 2 * PATIENCE });
vi.waitFor = (callback, options) =>
    waitFor(callback, typeof options === 'number' ? options : { timeout: PATIENCE, ...options });

// Calls are counted from the start in each test. The files that run in the same process share the storage, and what one
// leaves (the queue of the player) must not reach the next
beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    sessionStorage.clear();
});

// Neither has jsdom anything that is seen
window.IntersectionObserver ??= class {
    observe() {}
    disconnect() {}
} as unknown as typeof IntersectionObserver;
window.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
} as unknown as typeof ResizeObserver;

// jsdom gaps used by @litline/design (theme and overlays)
if (!window.matchMedia) {
    Object.defineProperty(window, 'matchMedia', {
        writable: true,
        value: (query: string): MediaQueryList =>
            ({
                matches: false,
                media: query,
                onchange: null,
                addListener: () => undefined,
                removeListener: () => undefined,
                addEventListener: () => undefined,
                removeEventListener: () => undefined,
                dispatchEvent: () => false,
            }) as MediaQueryList,
    });
}
