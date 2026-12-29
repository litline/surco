import { HTTPError } from '../../crosscutting/common/errors/http-error';

const AUDIO = /\.(aac|aif|aiff|alac|flac|m4a|m4b|mka|mp3|mp4|oga|ogg|opus|wav|weba|wma)$/i;
const IMAGE = /\.(avif|gif|jpe?g|png|webp)$/i;

/** Some browsers do not know what a FLAC is: then, its name says it */
export function kindOf(type = '', name = '') {
    if (type.startsWith('audio/') || AUDIO.test(name)) {
        return 'audio';
    }

    if (type.startsWith('image/') || IMAGE.test(name)) {
        return 'image';
    }

    throw new HTTPError(400, 'NOT_MUSIC', 'It is neither a song nor a cover');
}
