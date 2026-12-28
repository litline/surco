import { Component, ElementRef, inject, output, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlDivider } from '@litline/design/divider';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';

import { DeviceStore } from '../../../device/device.store';

import { FeedbackService } from '../../services/feedback.service';
import { SessionStore } from '../../stores/session.store';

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
                    @if (session.administrates()) {
                        <a ll-menu-item routerLink="/admin">
                            <ll-icon>group</ll-icon> {{ 'admin.title' | transloco }}
                        </a>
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

    protected readonly session = inject(SessionStore);

    private readonly device = inject(DeviceStore);
    private readonly feedback = inject(FeedbackService);
    private readonly form = viewChild<ElementRef<HTMLFormElement>>('logout');

    protected async leave() {
        if (this.device.collections().length && !(await this.feedback.confirm('account.leave', undefined, null))) {
            return;
        }

        this.leaving.emit();
        // If it takes too long, it is finished the next time that somebody opens Surco
        await Promise.race([this.device.wipe(), new Promise((resolve) => setTimeout(resolve, PATIENCE))]);
        this.form()?.nativeElement.submit();
    }
}
