import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { ADA_ME, getApi, getSong, PATIO } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { getScreen } from '@mocks/screen.mock';

import { Album, Explore } from '@package';

import { SessionStore } from '@common/stores/session.store';

import { PlayerStore } from '../../player/player.store';
import { SongList } from '../components/song-list/song-list';
import { choosing, discoverResolver } from '../music.resolvers';

import { Discover } from './discover';

const RECORD: Album = { ...PATIO, publishedAt: '2026-12-01T10:00:00.000Z' };
const FOUND: Explore = {
    lists: [
        { id: 'discover', tracks: 30 },
        { id: 'mix1', tracks: 30, about: ['Triana', 'Smash'], coverId: 'cover' },
    ],
    albums: [RECORD],
    because: [
        {
            artist: { id: 'triana', name: 'Triana' },
            artists: [{ id: 'smash', name: 'Smash', albums: 1, tracks: 1 }],
        },
    ],
    ways: {
        genres: [{ word: 'Rock', tracks: 12, coverId: 'cover' }],
        moods: [],
        decades: [{ word: 1970, tracks: 1 }],
    },
    taste: {
        artists: [{ id: 'triana', name: 'Triana' }],
        genres: [
            { word: 'Rock', part: 0.5 },
            { word: 'Flamenco', part: 0.25 },
        ],
        decades: [],
        ...{ heard: 12, songs: 340 },
    },
};

describe('Discover', () => {
    const api = getApi();
    const play = vi.fn();
    const open = async (url: string) => {
        api.me.mockResolvedValue(ADA_ME);
        await TestBed.inject(SessionStore).refresh();
        const screen = getScreen((await RouterTestingHarness.create(url)).fixture);
        await screen.settle();

        return screen;
    };

    beforeEach(() => {
        play.mockReset();
        TestBed.configureTestingModule({
            providers: provideAppTesting(api, [
                {
                    ...{ path: 'explore', component: Discover },
                    ...{ canActivate: [choosing], resolve: { explore: discoverResolver } },
                },
                { path: '**', children: [] },
            ]),
        });
    });
    afterEach(() => document.body.replaceChildren());

    it('should propose something, and say why', async () => {
        api.explore.mockResolvedValue(FOUND);
        const screen = await open('/explore');

        expect(screen.all('ll-shelf h2').map((one) => one.textContent)).toStrictEqual([
            ...['Hecho para ti', 'Discos que no has escuchado', 'Porque escuchas a Triana'],
        ]);
        const tiles = screen.all<HTMLAnchorElement>('a[ll-cover-tile]');
        expect(tiles.map(({ pathname }) => pathname)).toStrictEqual([
            ...['/mine/discover', '/mine/mix1', '/albums/patio', '/artists/smash'],
        ]);
        expect(tiles[0].textContent).toContain('Mañana habrá otras');
        expect(tiles[1].textContent).toContain('Con Triana, Smash');

        // Without moods there is nothing to choose
        expect(screen.text()).not.toContain('Por estado de ánimo');
        expect(screen.all<HTMLAnchorElement>('a.way').map(({ pathname, search }) => pathname + search)).toStrictEqual([
            ...['/explore/songs?genres=Rock', '/explore/songs?decades=1970'],
        ]);
        expect(screen.text()).toContain('Años 1970');

        expect(screen.text()).toContain('Conoces 12 de 340 canciones');
        expect(screen.text()).toContain('Solo lo ves tú');
        expect(screen.all('.bar').map(({ style }) => style.width)).toStrictEqual(['100%', '50%']);
        expect(screen.text()).toContain('25 %');
    });

    it('should say how to begin to who has not listened to anything, and when there is nothing', async () => {
        api.explore.mockResolvedValueOnce({ ...FOUND, because: [], taste: undefined });
        const screen = await open('/explore');
        expect(screen.text()).toContain('Para empezar');
        expect(screen.text()).not.toContain('Tu perfil');

        const router = TestBed.inject(Router);
        api.explore.mockResolvedValueOnce({
            ...{ lists: [], albums: [], because: [], ways: { genres: [], moods: [], decades: [] } },
        });
        await router.navigateByUrl('/');
        await router.navigateByUrl('/explore');
        await screen.settle();
        expect(screen.text()).toContain('Todavía no hay música');

        api.explore.mockRejectedValueOnce(new Error('down'));
        await router.navigateByUrl('/');
        await router.navigateByUrl('/explore');
        await screen.settle();
        expect(screen.text()).toContain('Algo ha fallado');
    });

    it('should take the addresses of before to where songs are chosen', async () => {
        await open('/explore?genres=Rock&genres=Pop&view=pop');

        expect(TestBed.inject(Router).url).toBe('/explore/songs?genres=Rock&genres=Pop&view=pop');
        expect(api.explore).not.toHaveBeenCalled();
    });

    it('should go on with songs like one', async () => {
        TestBed.overrideProvider(PlayerStore, { useValue: { play, song: () => undefined, playing: () => false } });
        const [one, two] = [getSong('one'), getSong('two')];
        const fixture = TestBed.createComponent(SongList);
        fixture.componentRef.setInput('songs', [one]);
        const screen = getScreen(fixture);
        await screen.settle();

        const choose = async () => {
            screen.all('button[llTrackAction]')[0].click();
            await screen.settle();
            [...document.querySelectorAll<HTMLElement>('[ll-menu-item]')]
                .find(({ textContent }) => textContent!.includes('Más como esta'))!
                .click();
            await screen.settle();
        };
        api.songs.similar.mockResolvedValueOnce({ songs: [two], more: false });
        await choose();
        expect(api.songs.similar).toHaveBeenCalledWith('one');
        expect(play).toHaveBeenCalledWith([one, two], 0, undefined, 'similar');

        api.songs.similar.mockRejectedValueOnce(new Error('down'));
        await choose();
        expect(play).toHaveBeenCalledOnce();
    });
});
