/** How big an image is, and what tells it apart from the rest. Without a size, the browser can not open it */
export async function measureImage(image: Blob): Promise<{ width: number; height: number; print?: string }> {
    const print = await printOf(image).catch(() => undefined);

    try {
        const { width, height, close } = await createImageBitmap(image).then((bitmap) => ({
            ...{ width: bitmap.width, height: bitmap.height },
            close: () => bitmap.close(),
        }));

        close();

        return { width, height, ...(print && { print }) };
    } catch {
        return { width: 0, height: 0, ...(print && { print }) };
    }
}

/** SHA-256. Browsers only have it in `https` and in this machine */
async function printOf(image: Blob) {
    const digest = await crypto.subtle?.digest('SHA-256', await image.arrayBuffer());

    return digest && [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}
