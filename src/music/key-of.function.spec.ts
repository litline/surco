import { keyOf } from './key-of.function';

describe('keyOf', () => {
    it.each([
        ['los  planetas ', 'Los Planetas'],
        ['Mecano', 'MECANO'],
        ['Camaron de la Isla', 'Camarón de la Isla'],
        ['ÑU', 'ñu'],
        ['Sigur Ros', 'Sigur Rós'],
    ])('should be the same: %s and %s', (one, other) => {
        expect(keyOf(one)).toBe(keyOf(other));
    });

    it('should not take an "ñ" for an "n"', () => {
        expect(keyOf('Peña')).not.toBe(keyOf('Pena'));
    });
});
