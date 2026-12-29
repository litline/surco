import { DOCUMENT, inject, Injectable } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';

import { catchError, from, mergeMap, Observable, of } from 'rxjs';

import { onceLoaded } from '../functions/once-loaded.function';

/** The code of the other screens, so they do not wait for it. Only when this one has all that it needs */
@Injectable({ providedIn: 'root' })
export class CalmPreloading implements PreloadingStrategy {
    private readonly window = inject(DOCUMENT).defaultView;
    private loaded?: Promise<void>;

    public preload(_: Route, load: () => Observable<unknown>): Observable<unknown> {
        return from((this.loaded ??= this.window ? onceLoaded(this.window) : Promise.resolve())).pipe(
            mergeMap(load),
            // Its screen will ask for it again. The others go on
            catchError(() => of(null)),
        );
    }
}
