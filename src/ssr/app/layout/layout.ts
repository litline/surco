import {
    afterNextRender,
    afterRenderEffect,
    Component,
    computed,
    ElementRef,
    inject,
    input,
    signal,
    untracked,
    viewChild,
} from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlAlert } from '@litline/design/alert';
import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';
import { LlToolbarSpacer } from '@litline/design/toolbar';

import { AccountMenu } from '@common/components/account-menu/account-menu';
import { AppHeader } from '@common/components/app-header/app-header';
import { LanguageSwitch } from '@common/components/language-switch/language-switch';
import { LivingLogo } from '@common/components/living-logo/living-logo';
import { ThemeToggle } from '@common/components/theme-toggle/theme-toggle';
import { currentUrl } from '@common/functions/current-url.function';
import { screenScroll } from '@common/functions/screen-scroll.function';
import { APP_VERSION } from '@common/providers/app-version.provider';
import { SessionStore } from '@common/stores/session.store';

import { DownloadsStore } from '../device/downloads.store';
import { PlayerBar } from '../player/components/player-bar/player-bar';
import { PlayerStore } from '../player/player.store';

import { AppNav } from './components/app-nav/app-nav';

/** Around every screen. Whoever can not enter sees why, instead of the screen */
@Component({
    selector: 'app-layout',
    imports: [
        AccountMenu,
        AppHeader,
        AppNav,
        LanguageSwitch,
        LivingLogo,
        LlAlert,
        LlButton,
        LlIcon,
        LlToolbarSpacer,
        PlayerBar,
        RouterOutlet,
        ThemeToggle,
        TranslocoPipe,
    ],
    templateUrl: './layout.html',
    styleUrl: './layout.scss',
})
export class Layout {
    /** `?login=failed`, when the server could not finish the login */
    public readonly login = input<string>();

    private readonly content = viewChild<ElementRef<HTMLElement>>('content');

    protected readonly player = inject(PlayerStore);
    protected readonly session = inject(SessionStore);
    protected readonly version = inject(APP_VERSION);
    /** The logo draws itself when the page is ready */
    protected readonly drawn = signal(false);

    private readonly downloads = inject(DownloadsStore);
    private readonly url = currentUrl();
    private readonly path = computed(() => this.url().split(/[?#]/)[0]);

    constructor() {
        afterNextRender(() => this.drawn.set(true));
        const place = screenScroll(() => this.content()?.nativeElement.scrollTop ?? 0);

        // Only in the browser, and only for whoever is inside
        afterRenderEffect(() => {
            const state = this.session.state();

            untracked(() => {
                if (state === 'ready') {
                    this.player.start();
                    this.downloads.start();
                } else if (state === 'forbidden') {
                    this.player.forget();
                } else {
                    // What is kept in the device would go on playing
                    this.player.pause();
                }
            });
        });

        // Another screen starts from the top, and one of before, where it was
        afterRenderEffect(() => {
            this.path();
            this.content()?.nativeElement.scrollTo?.({ top: place() });
        });
    }
}
