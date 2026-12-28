/** The same that PostgreSQL does with the names (`002-listening.ts`) */
export const searchKey = (text: string) =>
    text
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .toLowerCase()
        .trim();

/** What is looked for, as `like` takes it. Each word can be anywhere */
export const searchWords = (text: string) =>
    searchKey(text)
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 10)
        .map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`);
