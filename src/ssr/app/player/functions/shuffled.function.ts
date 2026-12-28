/** The same things in any order */
export function shuffled<T>(items: readonly T[]): T[] {
    const mixed = [...items];

    for (let last = mixed.length - 1; last > 0; last--) {
        const other = Math.floor(Math.random() * (last + 1));

        [mixed[last], mixed[other]] = [mixed[other], mixed[last]];
    }

    return mixed;
}
