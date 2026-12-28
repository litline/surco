import { computed, linkedSignal } from '@angular/core';

/** What a screen shows of a long list, and how many are added each time. A few more than what fits in a big one */
const FEW = 40;

/**
 * A long list, little by little: drawing hundreds of rows at once stops a phone for seconds. What is missing is asked
 * for with `Rest`, at the end of the list
 */
export function fewAtFirst<T extends { id: string }>(items: () => T[] | undefined, few = FEW) {
    const count = linkedSignal<T[] | undefined, number>({
        source: items,
        // The same list with a change stays as long as it was
        computation: (now, before) => (before && now?.[0]?.id === before.source?.[0]?.id ? before.value : few),
    });

    return {
        shown: computed(() => (items() ?? []).slice(0, count())),
        /** How many are missing */
        rest: computed(() => Math.max(0, (items()?.length ?? 0) - count())),
        more: () => count.update((now) => now + few),
    };
}
