import 'reflect-metadata';

import { registerLocaleData } from '@angular/common';
import localeEs from '@angular/common/locales/es';
import { beforeEach, vi } from 'vitest';

registerLocaleData(localeEs);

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
