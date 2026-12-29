import { TestBed } from '@angular/core/testing';

import { firstValueFrom, of, throwError } from 'rxjs';

import { CalmPreloading } from './calm-preloading.strategy';

describe('CalmPreloading', () => {
    afterEach(() => vi.restoreAllMocks());

    it('should bring the other screens once this one has everything', async () => {
        const state = vi.spyOn(document, 'readyState', 'get').mockReturnValue('interactive');
        const load = vi.fn(() => of('screen'));
        const screen = firstValueFrom(TestBed.inject(CalmPreloading).preload({}, load));

        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(load).not.toHaveBeenCalled();

        state.mockReturnValue('complete');
        window.dispatchEvent(new Event('load'));
        await expect(screen).resolves.toBe('screen');
    });

    it('should go on when one does not arrive', async () => {
        const lost = () => throwError(() => new Error('Any'));

        await expect(firstValueFrom(TestBed.inject(CalmPreloading).preload({}, lost))).resolves.toBeNull();
    });
});
