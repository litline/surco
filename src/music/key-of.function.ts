/** Two names with the same key are the same one: neither capitals, nor accents, nor spaces matter. An `ñ` does */
export function keyOf(name: string): string {
    return name
        .normalize('NFD')
        .replace(/(?<!n)\u0303|[^\P{M}\u0303]/giu, '')
        .normalize('NFC')
        .toLowerCase()
        .replace(/\s+/g, ' ')
        .trim();
}
