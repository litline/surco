const mix = (hash: number, text: string) => {
    for (let index = 0; index < text.length; index++) {
        hash = Math.imul(hash ^ text.charCodeAt(index), 0x01000193);
    }

    return hash;
};

/** From 0 to 1, always the same for the same seed and the same text: FNV-1a, with the bits mixed at the end */
export function chances(seed: string) {
    const start = mix(0x811c9dc5, seed);

    return (text: string) => {
        let hash = mix(start, text);

        hash = Math.imul(hash ^ (hash >>> 16), 0x85ebca6b);
        hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35);

        return ((hash ^ (hash >>> 16)) >>> 0) / 2 ** 32;
    };
}
