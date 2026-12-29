import { IAlbumDraft } from './album-draft.interface';
import { renameArtist } from './change-songs.function';
import { keyOf } from './key-of.function';

/** Somebody has said who this name is. In the whole record: two with the same name do not play together */
export function chooseArtist(album: IAlbumDraft, name: string, label: string, sure = true): IAlbumDraft {
    const { [keyOf(name)]: _before, ...who } = album.who ?? {};

    return { ...renameArtist(album, name, label), who: { ...who, [keyOf(label)]: sure } };
}
