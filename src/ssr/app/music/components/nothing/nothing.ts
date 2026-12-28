import { Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { TranslocoPipe } from '@jsverse/transloco';

import { LlButton } from '@litline/design/button';
import { LlIcon } from '@litline/design/icon';

/** A screen that could not be loaded, or of something that is not there anymore */
@Component({
    selector: 'app-nothing',
    imports: [LlButton, LlIcon, RouterLink, TranslocoPipe],
    template: `
        <div class="surco-empty">
            <ll-icon [size]="32">{{ problem() === 'missing' ? 'search_off' : 'error' }}</ll-icon>
            <p class="ll-body-md surco-muted">
                {{ (problem() === 'missing' ? 'music.missing' : 'broken.text') | transloco }}
            </p>
            <a ll-button routerLink="/">{{ 'music.back' | transloco }}</a>
        </div>
    `,
})
export class Nothing {
    public readonly problem = input<'error' | 'missing'>();
}
