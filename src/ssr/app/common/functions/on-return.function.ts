/**
 * When somebody comes back to the page after a while. An app that plays music can be open for days, and what the page
 * asked when it opened gets old. Returns how to stop it
 */
export function onReturn(document: Document, after: number, act: () => void) {
    let last = Date.now();
    const listener = () => {
        if (document.visibilityState === 'visible' && Date.now() - last >= after) {
            last = Date.now();
            act();
        }
    };

    document.addEventListener('visibilitychange', listener);

    return () => document.removeEventListener('visibilitychange', listener);
}
