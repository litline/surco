import { HTTPError } from '../../crosscutting/common/errors/http-error';

/** An image that the browser has already made small */
export function toWebP(text: string): Buffer {
    const bytes = Buffer.from(text, 'base64');

    if (bytes.toString('latin1', 0, 4) !== 'RIFF' || bytes.toString('latin1', 8, 12) !== 'WEBP') {
        throw new HTTPError(400, 'BAD_REQUEST', 'The cover is not a WebP');
    }

    return bytes;
}
