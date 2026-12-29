const SMALL = 96;
const LARGE = 512;
/**
 * Measured with 11 covers: from 0.85 to 0.75 each large one goes from 60 KB to 40, and nobody sees it at the size that
 * the screens show them. Under it, flat colours begin to have steps
 */
const WEBP = 0.75;
/** It needs a bit more to look the same */
const JPEG = 0.8;

function toBase64(image: Blob): Promise<string> {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();

        reader.onload = () => resolve((reader.result as string).split(',')[1]);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(image);
    });
}

function encode(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
    return new Promise((resolve, reject) =>
        canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('It can not be drawn'))), type, quality),
    );
}

async function draw(image: ImageBitmap, most: number): Promise<Blob> {
    const canvas = document.createElement('canvas');
    const side = Math.min(image.width, image.height);
    // A bigger one would have more bytes and nothing else
    const size = Math.min(most, side);
    const context = canvas.getContext('2d')!;

    canvas.width = size;
    canvas.height = size;
    context.imageSmoothingQuality = 'high';
    // The center of it: the screens only have squares
    context.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, size, size);

    const small = await encode(canvas, 'image/webp', WEBP);

    // Safari and the app of Linux can not write it, and give a PNG without saying anything
    return small.type === 'image/webp' ? small : encode(canvas, 'image/jpeg', JPEG);
}

/** The two sizes that the screens use, in base64. The original goes to Vitral */
export async function shrinkCover(file: Blob): Promise<{ small: string; large: string }> {
    const image = await createImageBitmap(file);

    try {
        return { small: await toBase64(await draw(image, SMALL)), large: await toBase64(await draw(image, LARGE)) };
    } finally {
        image.close();
    }
}
