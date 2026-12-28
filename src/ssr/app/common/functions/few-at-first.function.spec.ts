import { signal } from '@angular/core';

import { fewAtFirst } from './few-at-first.function';

const some = (count: number, start = 0) => Array.from({ length: count }, (_, index) => ({ id: `${start + index}` }));

describe('fewAtFirst', () => {
    it('should show a long list little by little', () => {
        const items = signal<{ id: string }[] | undefined>(undefined);
        const list = fewAtFirst(items, 10);
        const seen = () => [list.shown().length, list.rest()];

        expect(seen()).toStrictEqual([0, 0]);
        items.set(some(25));
        expect(seen()).toStrictEqual([10, 15]);
        list.more();
        expect(seen()).toStrictEqual([20, 5]);
        list.more();
        expect(seen()).toStrictEqual([25, 0]);

        // One less: it is still the same list
        items.set(some(24));
        expect(seen()).toStrictEqual([24, 0]);
        items.set(some(25, 100));
        expect(seen()).toStrictEqual([10, 15]);
    });
});
