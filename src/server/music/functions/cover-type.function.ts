/** What a cover is, by its first bytes. Safari and the app of Linux can not write WebP: theirs are JPEG */
export function coverType(bytes: Buffer): 'image/jpeg' | 'image/webp' | undefined {
    if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') {
        return 'image/webp';
    }

    return bytes.toString('latin1', 0, 3) === '\xff\xd8\xff' ? 'image/jpeg' : undefined;
}
