import { afterRenderEffect, Component, DestroyRef, ElementRef, inject, input, output, viewChild } from '@angular/core';

/**
 * The last one of a list that is not drawn whole. It takes the place of the ones that are missing, so the screen can go
 * back to where it was, and says when it is almost seen
 */
@Component({
    selector: 'li[appRest]',
    template: '<span #near></span>',
    styles: `
        :host {
            position: relative;
            grid-column: 1 / -1;
            pointer-events: none;
            /* The browser would follow it down as the others arrive */
            overflow-anchor: none;
        }

        /* Before the end, so nobody sees it empty */
        span {
            position: absolute;
            inset: -1200px 0 0;
        }
    `,
    host: { 'aria-hidden': 'true' },
})
export class Rest {
    /** How many are missing */
    public readonly appRest = input.required<number>();
    public readonly reached = output();

    private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    private readonly near = viewChild.required<ElementRef<HTMLElement>>('near');

    constructor() {
        let observer: IntersectionObserver | undefined;

        inject(DestroyRef).onDestroy(() => observer?.disconnect());

        afterRenderEffect({
            earlyRead: () => {
                const { children } = this.host.parentElement!;
                const first = children[0] as HTMLElement;

                // As tall as the ones that are already there
                return ((this.host.offsetTop - first.offsetTop) / (children.length - 1 || 1)) * this.appRest();
            },
            write: (height) => {
                this.host.style.height = `${height()}px`;
            },
            read: () => {
                this.appRest();
                observer ??= new IntersectionObserver(
                    (entries) => entries.some(({ isIntersecting }) => isIntersecting) && this.reached.emit(),
                );
                // It only says what changes. Looking again, it also says that it is still seen
                observer.disconnect();
                observer.observe(this.near().nativeElement);
            },
        });
    }
}
