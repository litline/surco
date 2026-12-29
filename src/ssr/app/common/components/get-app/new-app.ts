import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';

import { InstallersStore } from '../../stores/installers.store';

/**
 * To change the app for the last one, inside of it. Without a tab of its own: the app opens in the browser of the user
 * whatever is not Surco (`stays` in native/app/src/lib.rs), and in Linux it does not open tabs
 */
@Component({
    selector: 'app-new-app',
    imports: [LlButton, TranslocoPipe],
    template: `
        @for (one of installers.newer(); track one.format) {
            <a ll-button="text" size="sm" [href]="one.url">
                {{ (installers.newer().length > 1 ? 'installers.' + one.format : 'installers.download') | transloco }}
            </a>
        }
    `,
    styles: `
        :host {
            display: inline-flex;
            flex-wrap: wrap;
        }
    `,
})
export class NewApp {
    protected readonly installers = inject(InstallersStore);
}
