import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { BytesPipe } from '../../pipes/bytes.pipe';
import { InstallersStore } from '../../stores/installers.store';

/**
 * The app: first the one of this device, and then the rest. In a tab of its own: there Brave asks whether to keep a file
 * that can be dangerous, as it says of any installer, and here it does nothing
 */
@Component({
    selector: 'app-get-app',
    imports: [BytesPipe, LlButton, LlIcon, TranslocoPipe],
    template: `
        @if (installers.recommended(); as one) {
            <a ll-button target="_blank" rel="noopener" [href]="one.url">
                <ll-icon>download</ll-icon> {{ 'installers.' + one.format | transloco }}
            </a>
            <p class="ll-caption ll-tabular">{{ one.version }} · {{ one.size | bytes }}</p>
        }
        @if (installers.others().length) {
            <p class="ll-body-sm surco-muted others">
                {{ (installers.recommended() ? 'installers.also' : 'installers.for') | transloco }}
            </p>
            <div>
                @for (one of installers.others(); track one.format) {
                    <a ll-button="text" size="sm" target="_blank" rel="noopener" [href]="one.url">
                        {{ 'installers.' + one.format | transloco }}
                    </a>
                }
            </div>
        }
    `,
    styles: `
        :host {
            display: grid;
            justify-items: start;
            gap: 8px;
        }

        p {
            margin: 0;
        }

        .others:not(:first-child) {
            margin-top: 8px;
        }

        div {
            display: flex;
            flex-wrap: wrap;
            gap: 4px;
            /* The text of the first one, in line with the rest */
            margin-inline-start: -7px;
        }
    `,
})
export class GetApp {
    protected readonly installers = inject(InstallersStore);
}
