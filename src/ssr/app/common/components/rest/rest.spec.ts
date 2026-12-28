import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { fewAtFirst } from '@common/functions/few-at-first.function';

import { Rest } from './rest';

@Component({
    imports: [Rest],
    template: `<ol>
        @for (one of list.shown(); track one.id) {
            <li class="row">{{ one.id }}</li>
        }
        @if (list.rest(); as rest) {
            <li [appRest]="rest" (reached)="list.more()"></li>
        }
    </ol>`,
})
class Screen {
    public readonly items = signal(Array.from({ length: 25 }, (_, index) => ({ id: `${index}` })));
    public readonly list = fewAtFirst(this.items, 10);
}

describe('Rest', () => {
    let see: (seen: boolean) => void;
    const disconnect = vi.fn();
    const observe = vi.fn();

    beforeEach(() =>
        vi.stubGlobal(
            'IntersectionObserver',
            class {
                public readonly observe = observe;
                public readonly disconnect = disconnect;

                constructor(tell: (entries: { isIntersecting: boolean }[]) => void) {
                    see = (isIntersecting) => tell([{ isIntersecting }]);
                }
            },
        ),
    );
    afterEach(() => {
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('should ask for more until there is nothing else, in the place of what is missing', async () => {
        // Each row of 50, and this one after them
        vi.spyOn(HTMLElement.prototype, 'offsetTop', 'get').mockImplementation(function (this: HTMLElement) {
            return [...this.parentElement!.children].indexOf(this) * 50;
        });
        const fixture = TestBed.createComponent(Screen);
        const rows = () => fixture.nativeElement.querySelectorAll('.row').length;
        const rest = () => (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[aria-hidden]');
        await fixture.whenStable();

        expect(rows()).toBe(10);
        expect(rest()!.style.height).toBe('750px');
        see(false);
        await fixture.whenStable();
        expect(rows()).toBe(10);

        see(true);
        await fixture.whenStable();
        expect(rows()).toBe(20);
        expect(rest()!.style.height).toBe('250px');
        // It looks again: it may still be seen
        expect(observe).toHaveBeenCalledTimes(2);

        see(true);
        await fixture.whenStable();
        expect(rows()).toBe(25);
        expect(rest()).toBeNull();
        expect(disconnect).toHaveBeenCalledTimes(3);
    });
});
