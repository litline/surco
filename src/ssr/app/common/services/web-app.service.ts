import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';

import { isApp } from '../../native/is-app.function';

import { ByHand, byHand } from '../functions/by-hand.function';
import { onceLoaded } from '../functions/once-loaded.function';

/** Chrome, and the browsers that come from it, say with this that they can install the page */
interface IInstallEvent extends Event {
    prompt(): Promise<unknown>;
}

interface IWebAppWindow extends Window {
    /** The one that arrived before this code did (`index.html`) */
    surcoInstall?: IInstallEvent;
    launchQueue?: { setConsumer(consumer: (launch: { targetURL?: string }) => void): void };
}

/** What the server answers, and is not a screen */
const APART = /^\/(api|auth)\//;

/** Surco installed from the browser, without any file: for whoever has no installer, or does not want it */
@Injectable({ providedIn: 'root' })
export class WebApp {
    private readonly router = inject(Router);
    private readonly window = inject(DOCUMENT).defaultView as IWebAppWindow | null;
    private readonly event = signal<IInstallEvent | undefined>(undefined);
    private readonly menu = signal<ByHand | undefined>(undefined);
    private readonly here = signal(false);

    /** This page is already the one that was installed */
    public readonly installed = this.here.asReadonly();
    /** How it is installed here: with a button of ours, or from a menu of the browser. Nothing when it can not be */
    public readonly way = computed(() => (this.installed() ? undefined : this.event() ? 'button' : this.menu()));

    /** Only once, in the browser */
    public start() {
        const window = this.window!;

        // The app of the installers is another thing
        if (isApp()) {
            return;
        }

        this.here.set(
            !!window.matchMedia?.('(display-mode: standalone)').matches ||
                !!(window.navigator as { standalone?: boolean }).standalone,
        );
        this.event.set(window.surcoInstall);
        window.addEventListener('beforeinstallprompt', (event) => this.event.set(event as IInstallEvent));
        window.addEventListener('appinstalled', () => this.here.set(true));
        // Whoever has a button for it says so when the page has loaded
        void onceLoaded(window).then(() => this.menu.set(byHand(window.navigator)));
        // A shortcut, or a link, with Surco already open: opening the page again would stop the music
        window.launchQueue?.setConsumer(({ targetURL }) => targetURL && this.open(new URL(targetURL)));
    }

    /** The browser asks. It lets do it only once with each event, and gives another one if the answer is no */
    public async install() {
        const event = this.event();

        this.event.set(undefined);
        await event?.prompt();
    }

    private open({ origin, pathname, search, href }: URL) {
        if (origin !== this.window!.location.origin || APART.test(pathname)) {
            this.window!.location.assign(href);
        } else {
            void this.router.navigateByUrl(pathname + search);
        }
    }
}
