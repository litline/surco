import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { LL_TOOLBAR } from '@litline/design/toolbar';

import { LivingLogo } from '../living-logo/living-logo';

/** Top bar of every screen: brand, and on the right whatever the screen puts in it */
@Component({
    selector: 'app-header',
    imports: [...LL_TOOLBAR, LivingLogo, RouterLink],
    template: `
        <ll-toolbar maxWidth="none">
            <a llToolbarBrand class="app-header__brand" routerLink="/"><app-living-logo [size]="30" /> Surco</a>
            <ng-content />
        </ll-toolbar>
    `,
    styles: `
        :host {
            position: sticky;
            z-index: 5;
            top: 0;
            display: block;
            background: var(--ll-body);
            view-transition-name: app-header;
        }

        .app-header__brand {
            white-space: nowrap;
        }
    `,
})
export class AppHeader {}
