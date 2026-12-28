/**
 * The cover that somebody presses is the one of the next screen: it travels there instead of fading. It is told to the
 * browser before it looks at how everything was, and `styles.scss` has the other end
 */
export function shareCover(document: Document, path: string, finished: Promise<unknown>) {
    // The same record can be in two shelves, and two with the same name would stop everything
    const links = [...document.querySelectorAll<HTMLAnchorElement>('a[ll-cover-tile]')].filter(
        ({ pathname }) => pathname === path,
    );
    const link = links.find((one) => one === document.activeElement) ?? links[0];
    const cover = link?.querySelector<HTMLElement>('ll-cover');

    if (cover) {
        cover.style.setProperty('view-transition-name', 'app-cover');
        const forget = () => cover.style.removeProperty('view-transition-name');

        finished.then(forget, forget);
    }
}
