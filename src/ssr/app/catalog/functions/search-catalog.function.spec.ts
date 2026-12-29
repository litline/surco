import { CatalogAlbum } from '@package';
import { PATIO } from '@mocks/api.mock';

import { IFilter, searchCatalog, WITH_NOTE } from './search-catalog.function';

const NONE: IFilter = { text: '', artist: '', warning: '', order: 'updated' };
const album = (title: string, artist: string, changes: Partial<CatalogAlbum> = {}): CatalogAlbum => ({
    ...{ ...PATIO, title, artist: { id: artist, name: artist }, warnings: [] },
    ...changes,
});
const ALBUMS = [
    album('Agíla', 'Extremoduro', { released: '1996', updatedAt: '2026-12-02T10:00:00.000Z' }),
    album('El patio', 'Triana', { released: '1975', updatedAt: '2026-12-03T10:00:00.000Z', note: 'Falta la pista 4' }),
    album('Deltoya', 'Extremoduro', {
        ...{ released: '1992', updatedAt: '2026-12-01T10:00:00.000Z', warnings: [{ code: 'gap' as const, what: '4' }] },
    }),
];
const find = (filter: Partial<IFilter>) => searchCatalog(ALBUMS, { ...NONE, ...filter }).map(({ title }) => title);

describe('searchCatalog', () => {
    it('should find by any of its words, without minding how they are written', () => {
        expect(find({ text: 'AGILA' })).toStrictEqual(['Agíla']);
        expect(find({ text: 'extremo 1992' })).toStrictEqual(['Deltoya']);
        expect(find({ text: 'pista 4' })).toStrictEqual(['El patio']);
        expect(find({ text: 'nothing' })).toStrictEqual([]);
    });

    it('should filter by the artist, by what is wrong and by its note', () => {
        expect(find({ artist: 'Extremoduro' })).toStrictEqual(['Agíla', 'Deltoya']);
        expect(find({ warning: 'gap' })).toStrictEqual(['Deltoya']);
        expect(find({ warning: WITH_NOTE })).toStrictEqual(['El patio']);
    });

    it('should sort them', () => {
        expect(find({})).toStrictEqual(['El patio', 'Agíla', 'Deltoya']);
        expect(find({ order: 'artist' })).toStrictEqual(['Deltoya', 'Agíla', 'El patio']);
        expect(find({ order: 'title' })).toStrictEqual(['Agíla', 'Deltoya', 'El patio']);
        expect(find({ order: 'released' })).toStrictEqual(['Agíla', 'Deltoya', 'El patio']);
    });
});
