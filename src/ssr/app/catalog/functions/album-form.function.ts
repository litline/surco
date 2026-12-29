import { AlbumCreate, AlbumUpdate, CatalogAlbumDetail, TrackWrite } from '@package';

import { IAlbumDraft, ISongDraft } from '../../../../music/album-draft.interface';
import { confirmedAliases } from '../../../../music/apply-cleaning.function';

const DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/** What the form shows of a record that there is */
export function toDraft({ title, artist, type, released, license, credits, note, songs }: CatalogAlbumDetail): IAlbumDraft {
    return {
        title,
        artist: artist.name,
        type,
        released: released ?? '',
        license: license ?? '',
        credits: credits ?? '',
        note: note ?? '',
        songs: songs.map(({ id, fileName, title: name, artists, disc, track, year, genres, moods, tags, duration }) => ({
            ...{ key: id, fileName, title: name, artists: artists.map((one) => one.name), disc, track, year },
            ...{ genres, moods, tags, duration },
        })),
    };
}

/** What can not be saved, for the form to say it */
export function findMistakes({ title, artist, released, songs }: IAlbumDraft): string[] {
    return [
        ...(title.trim() ? [] : ['title']),
        ...(artist.trim() ? [] : ['artist']),
        ...(!released.trim() || DATE.test(released.trim()) ? [] : ['released']),
        ...(songs.every((song) => song.title.trim() && song.artists.length) ? [] : ['songs']),
    ];
}

const toTrack = (id: string, { title, artists, disc, track, year, genres, moods, tags }: ISongDraft): TrackWrite => ({
    ...{ id, title: title.trim(), artists, disc, track, year, genres, moods, tags },
});

const toAliases = (draft: IAlbumDraft) => {
    const aliases = confirmedAliases(draft);

    return aliases.length ? { aliases } : {};
};

export function toCreate(draft: IAlbumDraft, ids: string[], albumId?: string): AlbumCreate {
    const { title, artist, type, released, license, credits, note = '', songs } = draft;

    return {
        title: title.trim(),
        artist: artist.trim(),
        type,
        ...(released.trim() && { released: released.trim() }),
        ...(license.trim() && { license: license.trim() }),
        ...(credits.trim() && { credits: credits.trim() }),
        ...(note.trim() && { note: note.trim() }),
        ...(albumId && { albumId }),
        ...toAliases(draft),
        songs: songs.map((song, index) => toTrack(ids[index], song)),
    };
}

export const toUpdate = (draft: IAlbumDraft): AlbumUpdate => ({
    title: draft.title.trim(),
    artist: draft.artist.trim(),
    type: draft.type,
    released: draft.released.trim() || null,
    license: draft.license.trim() || null,
    credits: draft.credits.trim() || null,
    note: draft.note?.trim() || null,
    ...toAliases(draft),
    // Without songs there is nothing to say about them
    ...(draft.songs.length && { songs: draft.songs.map((song) => toTrack(song.key, song)) }),
});
