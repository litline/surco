/** As it is said: without capitals, accents or signs */
export const plain = (text: string) =>
    text
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]+/gu, ' ')
        .trim();

/** Whether it has all of these words, or their beginnings, in any order */
export const hasWords = (text: string, words: string) =>
    plain(words)
        .split(' ')
        .every((word) => ` ${plain(text)}`.includes(` ${word}`));
