import { freeLabel } from './free-label.function';
import { folderName, trackTags } from './track-tags.function';
import { lastWeeks, weekOf } from './week-of.function';

const ID = 'abcdef12-0000-4000-8000-000000000000';

describe('trackTags', () => {
    const album = { artist: { id: ID, name: 'Triana' }, label: { id: ID, name: 'El patio' }, type: 'album' as const };
    const track = { artists: [{ id: ID, name: 'Triana' }], disc: 1, genres: [], moods: [], tags: [] };

    it('should say everything that is known', () => {
        const all = trackTags(
            { ...album, released: '1975-04-14' },
            {
                artists: [...track.artists, { id: ID, name: 'Lole' }],
                disc: 2,
                track: 3,
                year: 1974,
                genres: ['Rock andaluz', 'rock andaluz'],
                moods: ['noche'],
                tags: ['directo'],
            },
        );

        expect(all).toStrictEqual([
            'kind:audio',
            `album-artist:${ID}-Triana`,
            'album:El patio',
            'type:album',
            'released:1975-04-14',
            `artist:${ID}-Triana`,
            `artist:${ID}-Lole`,
            'year:1974',
            'decade:1970',
            'genre:rock andaluz',
            'disc:2',
            'track:3',
            'mood:noche',
            'tag:directo',
        ]);
    });

    it('should cut the names that do not fit, without mixing two of them', () => {
        const name = 'á'.repeat(200);
        const [, , cut] = trackTags({ ...album, label: { id: ID, name } }, track);

        expect([...cut]).toHaveLength(64);
        expect(cut).toMatch(/^album:á+~abcdef$/);
        expect([...folderName({ id: ID, name })]).toHaveLength(128);
        expect(folderName({ id: ID, name: 'Short' })).toBe('Short');
    });
});

describe('weekOf', () => {
    it.each([
        ['2026-12-28', 'week:2026-53'],
        ['2027-01-01', 'week:2026-53'],
        ['2027-01-04', 'week:2027-01'],
        ['2024-12-30', 'week:2025-01'],
        ['2026-01-01', 'week:2026-01'],
    ])('should know the week of %s', (date, week) => {
        expect(weekOf(new Date(date))).toBe(week);
    });

    it('should go back in time', () => {
        expect(lastWeeks(new Date('2027-01-05'), 3)).toStrictEqual(['week:2027-01', 'week:2026-53', 'week:2026-52']);
    });
});

describe('freeLabel', () => {
    it('should tell apart the records with the same title', () => {
        expect(freeLabel('Weezer', '1994', [])).toBe('Weezer');
        expect(freeLabel('Weezer', '2001-05-15', ['weezer'])).toBe('Weezer (2001)');
        expect(freeLabel('Weezer', '2001', ['Weezer', 'Weezer (2001)'])).toBe('Weezer (2001) (2)');
        expect(freeLabel('Weezer', null, ['Weezer', 'Weezer (2)'])).toBe('Weezer (3)');
    });
});
