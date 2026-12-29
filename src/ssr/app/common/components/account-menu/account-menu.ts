import { Component, computed, ElementRef, inject, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlDivider } from '@litline/design/divider';
import { LlIcon } from '@litline/design/icon';
import { LlDialog } from '@litline/design/dialog';
import { LL_MENU } from '@litline/design/menu';

import { DeviceStore } from '../../../device/device.store';
import { isApp } from '../../../native/is-app.function';

import { FeedbackService } from '../../services/feedback.service';
import { WebApp } from '../../services/web-app.service';
import { InstallersStore } from '../../stores/installers.store';
import { SessionStore } from '../../stores/session.store';
import { GetAppDialog } from '../get-app/get-app-dialog';

/** ms to erase what the device keeps, before leaving */
const PATIENCE = 3000;

/** Who has entered, and the way out */
@Component({
    selector: 'app-account-menu',
    imports: [...LL_MENU, LlDivider, LlIcon, LlIconButton, RouterLink, TranslocoPipe],
    template: `
        @if (session.me(); as me) {
            <button
                ll-icon-button="text"
                type="button"
                [attr.aria-label]="'account.menu' | transloco"
                [llMenuTriggerFor]="menu"
            >
                <ll-icon>account_circle</ll-icon>
            </button>
            <!-- With a form, because only a POST of our own page can close the session -->
            <form #logout method="post" action="/auth/logout" hidden></form>
            <ng-template #menu>
                <ll-menu>
                    <div llMenuHeader>{{ me.name }}</div>
                    @if (me.authUrl && !session.offline()) {
                        <a ll-menu-item [href]="me.authUrl"><ll-icon>person</ll-icon> {{ 'account.profile' | transloco }}</a>
                    }
                    @if (session.state() === 'ready') {
                        <a ll-menu-item routerLink="/settings">
                            <ll-icon>settings</ll-icon> {{ 'settings.title' | transloco }}
                        </a>
                    }
                    @if (session.administrates()) {
                        <a ll-menu-item routerLink="/admin">
                            <ll-icon>group</ll-icon> {{ 'admin.title' | transloco }}
                        </a>
                    }
                    @if (offers()) {
                        <button ll-menu-item type="button" (triggered)="getApp()">
                            <ll-icon>download</ll-icon> {{ 'installers.get' | transloco }}
                        </button>
                    }
                    <!-- Without network the session can not be closed -->
                    @if (!session.offline()) {
                        <ll-divider />
                        <button ll-menu-item type="button" (triggered)="leave()">
                            <ll-icon>logout</ll-icon> {{ 'account.logout' | transloco }}
                        </button>
                    }
                </ll-menu>
            </ng-template>
        }
    `,
})
export class AccountMenu {
    /** What this device keeps of who leaves has to go too */
    public readonly leaving = output<void>();

    protected readonly app = isApp();
    protected readonly installers = inject(InstallersStore);
    protected readonly session = inject(SessionStore);
    protected readonly web = inject(WebApp);

    /** Installed from the browser, only what this device can change it for */
    protected readonly offers = computed(
        () =>
            !this.app &&
            (this.web.installed()
                ? !!this.installers.recommended()
                : !!this.installers.all().length || !!this.web.way()),
    );

    private readonly device = inject(DeviceStore);
    private readonly dialog = inject(LlDialog);
    private readonly feedback = inject(FeedbackService);
    private readonly form = viewChild<ElementRef<HTMLFormElement>>('logout');

    /** To choose: the one of this device is not always the one that is wanted */
    protected getApp() {
        this.dialog.open(GetAppDialog);
    }

    protected async leave() {
        if (this.device.collections().length && !(await this.feedback.confirm('account.leave', undefined, null))) {
            return;
        }

        this.leaving.emit();
        // If it takes too long, it is finished the next time that somebody opens Surco
        await Promise.race([this.device.wipe(), new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
        const form = this.form()?.nativeElement;

        // The session of the browser is another one
        if (form && this.app) {
            form.action = '/auth/logout?app=true';
        }

        form?.submit();
    }
}
