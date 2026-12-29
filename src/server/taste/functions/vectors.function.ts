/** How much two things say the same. Both have length 1, so it goes from 0 to 1 */
export function likeness(one: Map<string, number>, other: Map<string, number>): number {
    const [few, many] = one.size < other.size ? [one, other] : [other, one];
    let sum = 0;

    few.forEach((weight, word) => (sum += weight * (many.get(word) ?? 0)));

    return sum;
}

/** The same, with one to many others. Many songs say the same: each thing is only compared once */
export function likenessTo(one: Map<string, number>) {
    const known = new Map<Map<string, number>, number>();

    return (other: Map<string, number>) => {
        const before = known.get(other) ?? likeness(one, other);

        known.set(other, before);

        return before;
    };
}

/** With length 1. Nothing stays as nothing */
export function toUnit(words: Map<string, number>): Map<string, number> {
    const length = Math.hypot(...words.values());

    return length ? new Map([...words].map(([word, weight]) => [word, weight / length])) : words;
}

export const addTo = <K>(sums: Map<K, number>, key: K, amount: number) =>
    void sums.set(key, (sums.get(key) ?? 0) + amount);

/** Two reasons are better than one, and all of them together are never more than 1 */
export const either = (one: number, other: number) => 1 - (1 - one) * (1 - other);
