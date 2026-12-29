/** Who installs Surco from a menu of its browser, and which menu it is */
export type ByHand = 'iphone' | 'mac' | 'menu';

/** Safari can since this one */
const SAFARI = 17;

/** For the browsers that do not let a page have a button for it. Nothing in the ones that can not install */
export function byHand({ userAgent, maxTouchPoints }: Navigator): ByHand | undefined {
    // An iPad says that it is a Mac, and no Mac has a touch screen
    if (/iPhone|iPad|iPod/.test(userAgent) || (/Macintosh/.test(userAgent) && maxTouchPoints > 1)) {
        return 'iphone';
    }

    if (/Android/.test(userAgent)) {
        return 'menu';
    }

    const [, version] = /Macintosh.*Version\/(\d+).*Safari/.exec(userAgent) ?? [];

    return Number(version) >= SAFARI ? 'mac' : undefined;
}
