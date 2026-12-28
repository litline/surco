import { HTTPError } from '../../crosscutting/common/errors/http-error';
import { coverType } from '../../music/functions/cover-type.function';

/** An image that the browser has already made small */
export function toCover(text: string): Buffer {
    const bytes = Buffer.from(text, 'base64');

    if (!coverType(bytes)) {
        throw new HTTPError(400, 'BAD_REQUEST', 'The cover is neither a WebP nor a JPEG');
    }

    return bytes;
}
