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

    it('should have the next one and the one before at its sides, and go to them with a finger', async () => {
        const screen = getScreen(TestBed.createComponent(PlayerBar));
        const titles = () => screen.all('.ll-swipe__pane').map((one) => one.querySelector('a')!.textContent);
        const drag = async (distance: number) => {
            const swipe = screen.all('ll-swipe')[0];
            vi.spyOn(swipe, 'clientWidth', 'get').mockReturnValue(200);
            const point = (type: string, clientX: number) =>
                swipe.dispatchEvent(new PointerEvent(type, { clientX, pointerId: 1, pointerType: 'touch' }));
            point('pointerdown', 0);
            point('pointermove', Math.sign(distance) * 10);
            point('pointermove', distance);
            point('pointerup', distance);
            await screen.settle();
        };
        player.play(SONGS);
        await screen.settle();
        expect(titles()).toStrictEqual(['Song one', 'Song two']);

        await drag(-150);
        expect(player.song()).toBe(SONGS[1]);
        expect(titles()).toStrictEqual(['Song one', 'Song two', 'Song three']);
        // The button would go to the beginning of the same one
        player.seek(60);
        await drag(150);
        expect(player.song()).toBe(SONGS[0]);
        // There is nothing before the first one
        await drag(150);
        expect(player.song()).toBe(SONGS[0]);
        expect(player.playing()).toBe(true);

        // Unless it is a ring
        player.toggleRepeat();
        await screen.settle();
        expect(titles()).toStrictEqual(['Song three', 'Song one', 'Song two']);
        player.slide('previous');
        expect(player.song()).toBe(SONGS[2]);
        player.play([SONGS[0]]);
        expect(player.nextOne()).toBeUndefined();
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
