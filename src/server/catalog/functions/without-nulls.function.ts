type Clean<T> = { [key in keyof T]: Exclude<T[key], null> };

/** The database says `null`, and the contract leaves it out */
export const withoutNulls = <T extends object>(row: T) =>
    Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null && value !== undefined)) as Clean<T>;
