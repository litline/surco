import { Component, inject } from '@angular/core';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

import { BytesPipe } from '../../pipes/bytes.pipe';
import { WebApp } from '../../services/web-app.service';
import { InstallersStore } from '../../stores/installers.store';

/**
 * The app: first the one of this device, then the one that the browser installs, and then the rest. The files, in a tab
 * of their own: there Brave asks whether to keep one that can be dangerous, as it says of any installer, and here it
 * does nothing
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
        @switch (web.way()) {
            @case ('button') {
                <button ll-button type="button" (click)="web.install()">
                    <ll-icon>add_to_home_screen</ll-icon> {{ 'installers.web.button' | transloco }}
                </button>
                <p class="ll-caption">{{ 'installers.web.text' | transloco }}</p>
            }
            @case ('iphone') {
                <ol class="ll-body-md">
                    <li>
                        <span>{{ 'installers.web.iphone.share' | transloco }} <ll-icon size="18">ios_share</ll-icon></span>
                    </li>
                    <li>{{ 'installers.web.iphone.add' | transloco }}</li>
                    <li>{{ 'installers.web.enter' | transloco }}</li>
                </ol>
            }
            @case ('mac') {
                <ol class="ll-body-md">
                    <li>{{ 'installers.web.mac.menu' | transloco }}</li>
                    <li>{{ 'installers.web.mac.add' | transloco }}</li>
                    <li>{{ 'installers.web.enter' | transloco }}</li>
                </ol>
            }
            @case ('menu') {
                <p class="ll-body-sm surco-muted">{{ 'installers.web.menu' | transloco }}</p>
            }
        }
        @if (installers.others().length) {
            <p class="ll-body-sm surco-muted others">
                {{ (installers.recommended() || web.way() ? 'installers.also' : 'installers.for') | transloco }}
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

        /* Under the installer, it is the other way of doing it */
        p + button {
            margin-top: 8px;
        }

        ol {
            display: grid;
            gap: 6px;
            margin: 0;
            padding-inline-start: 20px;
            text-align: start;
        }

        ol ll-icon {
            vertical-align: -4px;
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
    protected readonly web = inject(WebApp);
}
