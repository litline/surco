import { afterNextRender, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';

import { AppWindow } from '@common/services/app-window.service';

import { Phone } from './native/phone.service';

@Component({
    selector: 'app-root',
    imports: [RouterOutlet],
    templateUrl: './app.html',
})
export class App {
    constructor() {
        const frame = inject(AppWindow);

        // It paints what is around the page from the beginning
        inject(Phone);
        // Before the logo draws itself: the first thing to see is the whole window
        afterNextRender(() => void frame.init());
    }
}
