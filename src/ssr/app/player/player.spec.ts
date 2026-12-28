import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi, getSong } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { FakeAudio } from '@mocks/audio.mock';
import { getScreen } from '@mocks/screen.mock';

import { SessionStore } from '@common/stores/session.store';

import { AudioSource } from './audio-source.service';
import { PlayerBar } from './components/player-bar/player-bar';
import { Now } from './now/now';
import { AUDIO, PlayerStore } from './player.store';
import { SongLoader } from './song-loader.class';

const SONGS = ['one', 'two', 'three'].map((id) => getSong(id));

describe('the player', () => {
    const api = getApi();
    let player: PlayerStore;

    beforeEach(async () => {
        localStorage.clear();
        vi.spyOn(SongLoader.prototype, 'want').mockImplementation(() => {});
        api.me.mockResolvedValue(ADA_ME);
        TestBed.configureTestingModule({
            providers: [
                provideAppTesting(api),
                { provide: AudioSource, useValue: { serve: vi.fn(), of: async (id: string) => id, keep: vi.fn() } },
                { provide: AUDIO, useValue: () => new FakeAudio() },
            ],
        });
        await TestBed.inject(SessionStore).refresh();
        player = TestBed.inject(PlayerStore);
    });
    afterEach(() => {
        vi.restoreAllMocks();
        document.body.replaceChildren();
    });

    it('should show what plays under every screen, and obey', async () => {
        const screen = getScreen(TestBed.createComponent(PlayerBar));
        await screen.settle();
        expect(screen.all('ll-player')).toHaveLength(0);

        player.play(SONGS);
        await screen.settle();
        await screen.settle();
        expect(screen.all('ll-player')[0].textContent).toContain('Song one');
        expect(screen.text()).toContain('Triana');
        await screen.press('Siguiente');
        expect(player.song()).toBe(SONGS[1]);
        await screen.press('Anterior');
        expect(player.song()).toBe(SONGS[0]);
        screen.all('button[ll-play-button]')[0].click();
        expect(player.playing()).toBe(false);

        await screen.press('Orden aleatorio');
        expect(player.shuffle()).toBe(true);
        await screen.press('Repetir');
        expect(player.repeat()).toBe('all');
        await screen.press('Se repite todo');
        expect(screen.button('Se repite esta canción').getAttribute('aria-pressed')).toBe('true');
    });

    it('should show the queue, and let change it', async () => {
        const screen = getScreen(TestBed.createComponent(Now));
        await screen.settle();
        expect(screen.text()).toContain('No suena nada');
        player.play(SONGS);
        await screen.settle();

        expect(screen.all('li[ll-track]')).toHaveLength(3);
        await screen.press('Quitar Song two de la cola');
        expect(player.queue()).toHaveLength(2);
        screen
            .all('button[llReorderHandle]')[0]
            .dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', keyCode: 40, bubbles: true }));
        await screen.settle();
        expect(player.queue().map(({ song }) => song.id)).toStrictEqual(['three', 'one']);
        screen.all('li[ll-track]')[0].querySelector<HTMLButtonElement>('.ll-track__play, button:not([llReorderHandle])')!.click();
        await screen.settle();
        expect(player.song()).toBe(SONGS[2]);
    });
});
