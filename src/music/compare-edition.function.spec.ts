import { IAlbumDraft } from './album-draft.interface';
import { acceptDifferences, compareEdition } from './compare-edition.function';
import { likeness, matchSongs } from './match-songs.function';

const song = (track: number, title: string, duration?: number) => ({
    ...{ key: `${track}`, title, track, duration, disc: 1, artists: ['Extremoduro'], fileName: '' },
    ...{ genres: [], moods: [], tags: [] },
});
const ALBUM: IAlbumDraft = {
    ...{ title: 'Agila', artist: 'Extremoduro', type: 'album', released: '1996', license: '', credits: '' },
    songs: [song(1, 'Buscando una luna', 238), song(2, 'Prometeo', 190), song(3, 'Sucede', 214), song(4, 'Bonus', 60)],
};
const EDITION = {
    title: 'Agíla',
    released: '1996-02-23',
    songs: [
        { title: 'Buscando una luna', disc: 1, track: 1, duration: 239 },
        { title: 'Sucede', disc: 1, track: 2, duration: 213 },
        { title: 'Prometeo…', disc: 1, track: 3, duration: 191 },
        { title: 'Todos me dicen', disc: 1, track: 4, duration: 300 },
    ],
};

describe('Comparing with an edition', () => {
    it('should know which song is each one', () => {
        expect(matchSongs(ALBUM.songs, EDITION.songs)).toStrictEqual([0, 2, 1, undefined]);
        // Its number says nothing by itself
        expect(matchSongs([song(4, 'Bonus')], EDITION.songs)).toStrictEqual([undefined]);
        // With another name, by how long it is
        expect(matchSongs([song(1, 'Pista 1', 240)], EDITION.songs)).toStrictEqual([0]);
        expect(matchSongs([song(1, 'Buscando una lunna')], EDITION.songs)).toStrictEqual([0]);
        expect(likeness(EDITION.songs, EDITION.songs)).toBe(1);
        expect(likeness(ALBUM.songs, EDITION.songs)).toBe(0.75);
        expect(likeness([], [])).toBe(0);
    });

    it('should say what is not the same, without minding the signs', () => {
        const { differences, missing, extra } = compareEdition(ALBUM, EDITION);

        expect(differences).toStrictEqual([
            { field: 'name', from: 'Agila', to: 'Agíla' },
            { field: 'released', from: '1996', to: '1996-02-23' },
            { field: 'title', key: '2', from: 'Prometeo', to: 'Prometeo…' },
            { field: 'track', key: '2', from: '1-2', to: '1-3' },
            { field: 'track', key: '3', from: '1-3', to: '1-2' },
        ]);
        expect(missing).toStrictEqual([EDITION.songs[3]]);
        expect(extra).toStrictEqual([{ key: '4', title: 'Bonus' }]);
        // It says it less exactly
        expect(
            compareEdition({ ...ALBUM, title: 'Agíla', released: '1996-02-23', songs: [] }, { ...EDITION, released: '1996', songs: [] })
                .differences,
        ).toStrictEqual([]);
    });

    it('should change only what is accepted', () => {
        const { differences } = compareEdition(ALBUM, EDITION);

        expect(acceptDifferences(ALBUM, [differences[0]])).toStrictEqual({ ...ALBUM, title: 'Agíla' });
        const all = acceptDifferences(ALBUM, differences);
        expect(all).toMatchObject({ released: '1996-02-23', songs: [{ track: 1 }, { track: 3 }, { track: 2 }, { track: 4 }] });
        expect(compareEdition(all, EDITION).differences).toStrictEqual([]);
    });
});
