import { Component, ElementRef, inject, viewChild } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlIconButton } from '@litline/design/button';
import { LlDivider } from '@litline/design/divider';
import { LlIcon } from '@litline/design/icon';
import { LL_MENU } from '@litline/design/menu';

import { SessionStore } from '../../stores/session.store';

/** Who has entered, and the way out */
@Component({
    selector: 'app-account-menu',
    imports: [...LL_MENU, LlDivider, LlIcon, LlIconButton, TranslocoPipe],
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
                    @if (me.authUrl) {
                        <a ll-menu-item [href]="me.authUrl"><ll-icon>person</ll-icon> {{ 'account.profile' | transloco }}</a>
                    }
                    <ll-divider />
                    <button ll-menu-item type="button" (triggered)="leave()">
                        <ll-icon>logout</ll-icon> {{ 'account.logout' | transloco }}
                    </button>
                </ll-menu>
            </ng-template>
        }
    `,
})
export class AccountMenu {
    protected readonly session = inject(SessionStore);

    private readonly form = viewChild<ElementRef<HTMLFormElement>>('logout');

    protected leave() {
        this.form()?.nativeElement.submit();
    }
}
