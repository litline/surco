const AUDIO = /\.(aac|aif|aiff|alac|flac|m4a|m4b|mka|mp3|mp4|oga|ogg|opus|wav|weba|wma)$/i;
const IMAGE = /\.(avif|gif|jpe?g|png|webp)$/i;

type Named = Pick<File, 'name' | 'type'>;

export const isAudio = ({ type, name }: Named) => type.startsWith('audio/') || AUDIO.test(name);
export const isImage = ({ type, name }: Named) => type.startsWith('image/') || IMAGE.test(name);
/** Only by its name: inside of a zip nothing else is known */
export const isWanted = (name: string) => AUDIO.test(name) || IMAGE.test(name);
