import { Component, computed, input } from '@angular/core';

import { LlCover } from '@litline/design/cover';

import { coverUrl } from '../../functions/cover-url.function';

/** Cover of a record, or the grooves of its title when it has none. Its title is always next to it: not said twice */
@Component({
    selector: 'app-album-cover',
    imports: [LlCover],
    template: `<ll-cover [src]="src() ?? address()" [name]="name()" />`,
    styles: `
        :host {
            display: block;
        }
    `,
})
export class AlbumCover {
    public readonly name = input.required<string>();
    /** The one of the server */
    public readonly coverId = input<string>();
    public readonly size = input<'large' | 'small'>('large');
    /** One that is still in this device */
    public readonly src = input<string>();

    protected readonly address = computed(() => coverUrl(this.coverId(), this.size()));
}
