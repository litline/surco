import {
    afterNextRender,
    afterRenderEffect,
    Component,
    computed,
    ElementRef,
    inject,
    Injector,
    input,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { Router, RouterOutlet } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton, LlIconButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';
import { LlToolbarSpacer } from '@litline/design/toolbar';

import { AccountMenu } from '@common/components/account-menu/account-menu';
import { AppHeader } from '@common/components/app-header/app-header';
import { GetApp } from '@common/components/get-app/get-app';
import { NewApp } from '@common/components/get-app/new-app';
import { LanguageSwitch } from '@common/components/language-switch/language-switch';
import { LivingLogo } from '@common/components/living-logo/living-logo';
import { ThemeToggle } from '@common/components/theme-toggle/theme-toggle';
import { WindowControls } from '@common/components/window-controls/window-controls';
import { currentUrl } from '@common/functions/current-url.function';
import { screenScroll } from '@common/functions/screen-scroll.function';
import { APP_VERSION } from '@common/providers/app-version.provider';
import { AppWindow } from '@common/services/app-window.service';
import { WebApp } from '@common/services/web-app.service';
import { InstallersStore } from '@common/stores/installers.store';
import { PageVersionStore } from '@common/stores/page-version.store';
import { SessionStore } from '@common/stores/session.store';

import { DownloadsStore } from '../device/downloads.store';
import { carLine } from '../native/car-line.function';
import { isApp } from '../native/is-app.function';
import { PlayerBar } from '../player/components/player-bar/player-bar';
import { PlayerStore } from '../player/player.store';
import { SharingStore } from '../sharing/sharing.store';

import { AppNav } from './components/app-nav/app-nav';

/** Around every screen. Whoever can not enter sees why, instead of the screen */
@Component({
    selector: 'app-layout',
    imports: [
        AccountMenu,
        AppHeader,
        AppNav,
        GetApp,
        LanguageSwitch,
        LivingLogo,
        LlAlert,
        LlButton,
        LlIcon,
        LlIconButton,
        LlToolbarSpacer,
        NewApp,
        PlayerBar,
        RouterOutlet,
        ThemeToggle,
        TranslocoPipe,
        WindowControls,
    ],
    templateUrl: './layout.html',
    styleUrl: './layout.scss',
})
export class Layout {
    /** `?login=failed`, when the server could not finish the login */
    public readonly login = input<string>();

    private readonly content = viewChild<ElementRef<HTMLElement>>('content');

    protected readonly frame = inject(AppWindow);
    protected readonly installers = inject(InstallersStore);
    protected readonly page = inject(PageVersionStore);
    protected readonly player = inject(PlayerStore);
    protected readonly session = inject(SessionStore);
    protected readonly version = inject(APP_VERSION);
    protected readonly web = inject(WebApp);
    protected readonly app = isApp();
    /** The app opens the browser of the user, and enters by itself when it ends there */
    protected readonly waiting = signal(false);
    /** The logo draws itself when the page is ready */
    protected readonly drawn = signal(false);

    private readonly router = inject(Router);
    /** Somebody has pressed something, and its screen waits for its data */
    protected readonly going = computed(() => !!this.router.currentNavigation());

    private readonly injector = inject(Injector);
    private readonly downloads = inject(DownloadsStore);
    private readonly sharing = inject(SharingStore);
    private readonly url = currentUrl();
    private readonly path = computed(() => this.url().split(/[?#]/)[0]);

    constructor() {
        afterNextRender(() => {
            this.drawn.set(true);
            void this.installers.watch();
            this.page.watch();
            this.web.start();
        });
        const place = screenScroll(() => this.content()?.nativeElement.scrollTop ?? 0);

        // Only in the browser, and only for whoever is inside
        afterRenderEffect(() => {
            const state = this.session.state();

            untracked(() => {
                if (state === 'ready') {
                    this.player.start();
                    this.downloads.start();
                    this.sharing.start();
                } else if (state === 'forbidden') {
                    this.player.forget();
                } else {
                    // What is kept in the device would go on playing
                    this.player.pause();
                }

                // Also without anybody inside: the car has to say why there is nothing
                if (carLine()) {
                    void import('../car/car.store').then(({ CarStore }) => this.injector.get(CarStore).start());
                }
            });
        });

        // Another screen starts from the top, and one of before, where it was
        afterRenderEffect(() => {
            this.path();
            this.content()?.nativeElement.scrollTo?.({ top: place() });
        });
    }

    protected enter() {
        this.waiting.set(this.app);
    }
}
