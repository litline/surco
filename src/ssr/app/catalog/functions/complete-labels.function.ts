import { IAlbumDraft } from '../../../../music/album-draft.interface';

/** What is known of a whole record */
export interface ILabels {
    genres: string[];
    released?: string;
}

export const lacksLabels = ({ released, songs }: IAlbumDraft) =>
    !released.trim() || songs.some(({ genres, year }) => !genres.length || !year);

/** Only what is not written: whoever wrote it knew it better */
export function completeLabels(album: IAlbumDraft, { genres, released }: ILabels): IAlbumDraft {
    const year = released ? Number(released.slice(0, 4)) : undefined;

    return {
        ...album,
        released: album.released.trim() || (released ?? ''),
        songs: album.songs.map((song) => ({
            ...song,
            genres: song.genres.length ? song.genres : genres,
            year: song.year ?? year,
        })),
    };
}
