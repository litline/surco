import { Song } from '@package';

import { withAlbum } from '../../music/functions/with-album.function';

import { Downloadable } from '../interfaces/device.interface';

/** What it is called in the device */
export const idOf = ({ kind, detail }: Downloadable) => `${kind}:${detail.id}`;

/** What there is to bring of something, as it goes to the queue */
export function songsOf({ kind, detail }: Downloadable): Song[] {
    return kind === 'song' ? [detail] : kind === 'album' ? withAlbum(detail) : detail.songs;
}

/** The same thing without the songs that are not published anymore, and with the others as they are now */
export function onlyWith(what: Downloadable, gone: ReadonlySet<string>, now: ReadonlyMap<string, Song>) {
    const left = songsOf(what).flatMap((song) => (gone.has(song.id) ? [] : [now.get(song.id) ?? song]));

    if (!left.length) {
        return undefined;
    }

    if (what.kind === 'song') {
        return { ...what, detail: left[0] };
    }

    const tracks = left.length;

    return what.kind === 'album'
        ? { ...what, detail: { ...what.detail, tracks, songs: what.detail.songs.filter(({ id }) => !gone.has(id)) } }
        : { ...what, detail: { ...what.detail, tracks, songs: left } };
}
