import { TestBed } from '@angular/core/testing';

import { provideAppTesting } from '@mocks/app-testing.mock';

import { LivingLogo } from './living-logo';

describe('LivingLogo', () => {
    it('should wave to who looks at it, and not to a finger', async () => {
        TestBed.configureTestingModule({ providers: provideAppTesting() });
        const fixture = TestBed.createComponent(LivingLogo);
        const logo = () => fixture.nativeElement.querySelector('ll-logo') as HTMLElement;
        const enter = (pointerType: string) => {
            const event = Object.assign(new Event('pointerenter'), { pointerType });
            fixture.nativeElement.dispatchEvent(event);
            fixture.detectChanges();
        };
        fixture.detectChanges();
        vi.useFakeTimers();

        enter('touch');
        expect(logo().ariaBusy).not.toBe('true');
        enter('mouse');
        expect(logo().getAttribute('aria-busy')).toBe('true');
        vi.advanceTimersByTime(700);
        fixture.detectChanges();
        expect(logo().getAttribute('aria-busy')).toBeNull();
        vi.useRealTimers();
    });
});
