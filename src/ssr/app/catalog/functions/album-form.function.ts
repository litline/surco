import { AlbumCreate, AlbumUpdate, CatalogAlbumDetail, TrackWrite } from '@package';

import { IAlbumDraft, ISongDraft } from '../../../../music/album-draft.interface';
import { confirmedAliases } from '../../../../music/apply-cleaning.function';
import { keyOf } from '../../../../music/key-of.function';
import { labelOf } from '../../../../music/label-of.function';
import { NOBODY, People } from '../../../../music/people.class';

const DATE = /^\d{4}(-\d{2}(-\d{2})?)?$/;

/** What the form shows of a record that there is */
export function toDraft({ title, artist, type, released, license, credits, note, unsure, songs }: CatalogAlbumDetail): IAlbumDraft {
    return {
        title,
        artist: labelOf(artist),
        who: Object.fromEntries(
            [artist, ...songs.flatMap(({ artists }) => artists)].map((one) => [keyOf(labelOf(one)), !unsure.includes(one.id)]),
        ),
        type,
        released: released ?? '',
        license: license ?? '',
        credits: credits ?? '',
        note: note ?? '',
        songs: songs.map(({ id, fileName, title: name, artists, disc, track, year, genres, moods, tags, duration }) => ({
            ...{ key: id, fileName, title: name, artists: artists.map(labelOf), disc, track, year },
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

const toTrack = (id: string, song: ISongDraft, album: IAlbumDraft, people: People): TrackWrite => {
    const { title, artists, disc, track, year, genres, moods, tags } = song;

    return {
        ...{ id, title: title.trim(), artists: artists.map((name) => people.refOf(name, album)), disc, track, year, genres, moods, tags },
    };
};

const toAliases = (draft: IAlbumDraft, people: People) => {
    // Whoever is not clear goes only by its name: the API does not link it
    const refOf = (name: string) => (people.who(name, draft).state === 'unsure' ? name : people.refOf(name, draft));
    const aliases = confirmedAliases(draft).map(({ artist, other }) => ({ artist: refOf(artist), other: refOf(other) }));

    return aliases.length ? { aliases } : {};
};

export function toCreate(draft: IAlbumDraft, ids: string[], albumId?: string, people = NOBODY): AlbumCreate {
    const { title, artist, type, released, license, credits, note = '', songs } = draft;

    return {
        title: title.trim(),
        artist: people.refOf(artist, draft),
        type,
        ...(released.trim() && { released: released.trim() }),
        ...(license.trim() && { license: license.trim() }),
        ...(credits.trim() && { credits: credits.trim() }),
        ...(note.trim() && { note: note.trim() }),
        ...(albumId && { albumId }),
        ...toAliases(draft, people),
        songs: songs.map((song, index) => toTrack(ids[index], song, draft, people)),
    };
}

export const toUpdate = (draft: IAlbumDraft, people = NOBODY): AlbumUpdate => ({
    title: draft.title.trim(),
    artist: people.refOf(draft.artist, draft),
    type: draft.type,
    released: draft.released.trim() || null,
    license: draft.license.trim() || null,
    credits: draft.credits.trim() || null,
    note: draft.note?.trim() || null,
    ...toAliases(draft, people),
    // Without songs there is nothing to say about them
    ...(draft.songs.length && { songs: draft.songs.map((song) => toTrack(song.key, song, draft, people)) }),
});
