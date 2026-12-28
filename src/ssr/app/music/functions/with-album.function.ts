import { AlbumDetail, Song } from '@package';

/** The songs of a record as they go to the queue, where each one has to say from which record it is */
export const withAlbum = ({ id, title, coverId, songs }: AlbumDetail): Song[] =>
    songs.map((song) => ({ ...song, album: { id, title, ...(coverId && { coverId }) } }));
