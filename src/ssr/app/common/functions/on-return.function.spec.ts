import { onReturn } from './on-return.function';

describe('onReturn', () => {
    const show = (state: DocumentVisibilityState) => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue(state);
        document.dispatchEvent(new Event('visibilitychange'));
    };

    afterEach(() => {
        vi.useRealTimers();
        vi.restoreAllMocks();
    });

    it('should act when somebody comes back after a while, and only then', () => {
        vi.useFakeTimers();
        const act = vi.fn();
        const stop = onReturn(document, 1000, act);

        show('visible');
        expect(act).not.toHaveBeenCalled();
        vi.advanceTimersByTime(1000);
        show('hidden');
        expect(act).not.toHaveBeenCalled();
        show('visible');
        show('visible');
        expect(act).toHaveBeenCalledOnce();

        stop();
        vi.advanceTimersByTime(1000);
        show('visible');
        expect(act).toHaveBeenCalledOnce();
    });
});
