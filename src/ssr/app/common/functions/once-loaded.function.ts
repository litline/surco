/** ms for a browser that is always busy */
const PATIENCE = 2000;

/**
 * When the page has everything that is seen, and nothing else to do. What is only for later waits for this: on a slow
 * line it would take the place of the font, or of the code of this screen
 */
export async function onceLoaded(window: Window) {
    if (window.document.readyState !== 'complete') {
        await new Promise((resolve) => window.addEventListener('load', resolve, { once: true }));
    }

    await window.document.fonts?.ready;

    // Not in WebKit
    if ('requestIdleCallback' in window) {
        await new Promise((resolve) => window.requestIdleCallback(resolve, { timeout: PATIENCE }));
    }
}
