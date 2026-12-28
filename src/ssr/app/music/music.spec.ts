import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { SessionStore } from '@common/stores/session.store';

import { AlbumPage } from './album/album';
import { Albums } from './albums/albums';
import { MusicStore } from './music.store';

describe('music', () => {
    const api = getApi();
    const record = { ...PATIO, publishedAt: '2026-12-01T10:00:00.000Z' };
    const render = async (component: Type<unknown>) => {
        const screen = getScreen(TestBed.createComponent(component));
        await screen.settle();

        return screen;
    };

    beforeEach(() => TestBed.configureTestingModule({ providers: provideAppTesting(api) }));

    it('should show the records', async () => {
        api.albums.list.mockResolvedValue([{ ...record, coverId: 'cover' }]);
        await TestBed.inject(MusicStore).loadAlbums();
        const screen = await render(Albums);

        expect(screen.all<HTMLAnchorElement>('a[ll-cover-tile]')[0].href).toContain('/albums/patio');
        expect(screen.all<HTMLImageElement>('img')[0].src).toContain('/api/covers/cover/large');
        expect(screen.text()).toContain('Triana');
    });

    it('should say why there is none', async () => {
        api.albums.list.mockResolvedValue([]);
        await TestBed.inject(MusicStore).loadAlbums();
        expect((await render(Albums)).text()).toContain('aparecerá aquí');

        api.me.mockResolvedValue(ADA_ME);
        await TestBed.inject(SessionStore).refresh();
        expect((await render(Albums)).text()).toContain('publica el primero');

        api.albums.list.mockRejectedValue(new Error('down'));
        await TestBed.inject(MusicStore).loadAlbums();
        expect((await render(Albums)).all('ll-alert')).toHaveLength(1);
    });

    it('should show a record, with its discs and who plays each song', async () => {
        const [one, two] = PATIO.songs;
        api.albums.get.mockResolvedValue({
            ...{ ...record, credits: 'Gonzalo', license: 'CC' },
            songs: [one, { ...two, disc: 2, artists: [...two.artists, { id: 'smash', name: 'Smash' }] }],
        });
        await TestBed.inject(MusicStore).loadAlbum('patio');
        const screen = await render(AlbumPage);

        expect(screen.text()).toContain('1975 · 2 canciones · 13:51');
        expect(screen.text()).toContain('Disco 2');
        expect(screen.text()).toContain('Triana, Smash');
        expect(screen.text()).toContain('Gonzalo');
        expect(screen.text()).not.toContain('Editar');
    });

    it('should say that a record is not there', async () => {
        api.albums.get.mockRejectedValue(Object.assign(new Error('no'), { status: 404 }));
        await TestBed.inject(MusicStore).loadAlbum('patio');

        expect((await render(AlbumPage)).text()).toContain('Este disco no está');
    });
});
