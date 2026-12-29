import { TestBed } from '@angular/core/testing';

import { ADA_ME, getApi, getSong } from '@mocks/api.mock';
import { provideAppTesting } from '@mocks/app-testing.mock';
import { FakeAudio } from '@mocks/audio.mock';

import { Song } from '@package';

import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../device/device.store';

import { sourceOf } from './functions/source-of.function';
import { AudioSource } from './audio-source.service';
import { AUDIO, PlayerStore } from './player.store';
import { SongLoader } from './song-loader.class';

const [ONE, TWO, THREE] = ['one', 'two', 'three'].map((id) => getSong(id));

describe('PlayerStore', () => {
    const api = getApi();
    const actions = new Map<string, (details: object) => void>();
    const mediaSession = {
        metadata: undefined as unknown,
        setActionHandler: (name: string, work: (details: object) => void) => actions.set(name, work),
        setPositionState: vi.fn(),
    };
    let audios: FakeAudio[];
    let player: PlayerStore;
    let failure: ReturnType<typeof vi.spyOn>;
    let refuse: ReturnType<typeof vi.spyOn>;
    const source = { serve: vi.fn(), of: vi.fn(async (id: string) => `/audio/${id}`), keep: vi.fn() };

    const settle = () => new Promise((resolve) => setTimeout(resolve));
    /** The one that is heard */
    const heard = () => audios.find(({ paused, ended }) => !paused || ended)!;
    const titles = () => player.queue().map(({ song }) => song.id);

    const begin = async (agent = 'Linux') => {
        vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(agent);
        audios = [];
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({
            providers: [
                provideAppTesting(api),
                { provide: AudioSource, useValue: source },
                {
                    provide: AUDIO,
                    useValue: () => {
                        const audio = new FakeAudio();
                        audios.push(audio);

                        return audio;
                    },
                },
            ],
        });
        await TestBed.inject(SessionStore).refresh();
        refuse = vi.spyOn(TestBed.inject(FeedbackService), 'refuse').mockImplementation(() => {});
        player = TestBed.inject(PlayerStore);
        player.start();
    };

    beforeEach(async () => {
        localStorage.clear();
        Object.defineProperty(navigator, 'mediaSession', { value: mediaSession, configurable: true });
        vi.stubGlobal(
            'MediaMetadata',
            class {
                constructor(what: object) {
                    Object.assign(this, what);
                }
            },
        );
        vi.spyOn(SongLoader.prototype, 'want').mockImplementation(() => {});
        vi.spyOn(SongLoader.prototype, 'reach').mockReturnValue(0.5);
        failure = vi.spyOn(SongLoader.prototype, 'failureOf').mockReturnValue(undefined);
        api.me.mockResolvedValue(ADA_ME);
        api.songs.play.mockResolvedValue(undefined);
        await begin();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    it('should play a record until the end', async () => {
        player.play([ONE, TWO]);
        expect(player.waiting()).toBe(true);
        await settle();

        expect(heard().src).toBe('/audio/one');
        expect(player.playing()).toBe(true);
        expect(player.waiting()).toBe(false);
        expect(SongLoader.prototype.want).toHaveBeenLastCalledWith(['one', 'two']);
        heard().opens(100);
        heard().reaches(81);
        expect(player.time()).toBe(81);
        expect(player.buffer()).toBe(50);
        await settle();

        // It is already prepared in the other one
        expect(audios.map(({ src }) => src).sort()).toStrictEqual(['/audio/one', '/audio/two']);
        heard().ends();
        await settle();
        expect(player.song()).toBe(TWO);
        expect(audios.find(({ paused }) => !paused)!.src).toBe('/audio/two');

        audios.find(({ paused }) => !paused)!.ends();
        expect(player.playing()).toBe(false);
        expect(player.time()).toBe(0);
        player.toggle();
        await settle();
        expect(player.playing()).toBe(true);
    });

    it('should prepare both sounds with the first thing that is pressed, as Safari asks', async () => {
        const loads = audios.map((audio) => vi.spyOn(audio, 'load'));
        document.body.click();
        document.body.click();
        expect(loads.map(({ mock }) => mock.calls.length)).toStrictEqual([1, 1]);

        // Something already plays: that would stop it
        await begin();
        player.play([ONE]);
        await settle();
        document.body.click();
        expect(heard().src).toBe('/audio/one');
    });

    it('should load the song again when coming back to the web app of an iPhone, which loses its sound', async () => {
        Object.defineProperty(navigator, 'standalone', { value: true, configurable: true });
        await begin();
        player.play([ONE, TWO]);
        await settle();
        const audio = heard();
        const load = vi.spyOn(audio, 'load');
        audio.opens(100);
        audio.reaches(40);

        // It goes on playing: it has not lost anything
        document.dispatchEvent(new Event('visibilitychange'));
        player.toggle();
        player.toggle();
        await settle();
        expect(load).not.toHaveBeenCalled();

        player.pause();
        document.dispatchEvent(new Event('visibilitychange'));
        player.toggle();
        await settle();
        expect(load).toHaveBeenCalledTimes(1);
        expect(audio.currentTime).toBe(40);
        expect(player.playing()).toBe(true);
        delete (navigator as { standalone?: boolean }).standalone;
    });

    it('should start the next one before the end in Android, which takes the network from who is silent', async () => {
        await begin('Mozilla/5.0 (Linux; Android 14)');
        player.play([ONE, TWO]);
        await settle();
        const [first, second] = audios;
        first.opens(100);
        first.reaches(99);
        await settle();
        expect(player.song()).toBe(ONE);
        first.reaches(99.5, 0.25);
        await settle();

        expect(player.song()).toBe(TWO);
        expect(first.paused).toBe(false);
        expect(second.paused).toBe(false);
        first.ends();
        expect(player.song()).toBe(TWO);
        expect(player.playing()).toBe(true);
    });

    it('should count a song once, when it has been listened to', async () => {
        player.play([ONE]);
        await settle();
        heard().opens(200);
        heard().reaches(20);
        player.seek(150);
        heard().reaches(158);
        expect(api.songs.play).not.toHaveBeenCalled();
        heard().reaches(190);
        expect(api.songs.play).toHaveBeenCalledOnce();
        expect(api.songs.play).toHaveBeenCalledWith('one', { from: 'other' });
        // It was already listened to: this is not leaving it
        player.play([TWO]);
        expect(api.songs.play).toHaveBeenCalledOnce();
    });

    it('should say when a song was left, and where it was chosen', async () => {
        player.play([ONE, TWO], 0, false, 'discover');
        // Nothing has been heard yet
        player.play([ONE, TWO], 0, false, 'mix');
        await settle();
        heard().opens(200);
        heard().reaches(4);
        player.next();
        expect(api.songs.play).toHaveBeenCalledTimes(1);
        expect(api.songs.play).toHaveBeenLastCalledWith('one', { from: 'mix', skipped: true });

        await settle();
        heard().opens(200);
        heard().reaches(4);
        // Paused, it was not left for another one
        player.pause();
        player.jump(player.queue()[0].key);
        expect(api.songs.play).toHaveBeenCalledTimes(1);
        // After closing Surco it is still known
        expect(JSON.parse(localStorage.getItem('surco-queue-ada')!).from).toStrictEqual(['mix', 'mix']);
    });

    it('should know where songs were chosen by the address', () => {
        const all = [
            ...['/albums/one', '/artists/one?a=b', '/explore/songs?genres=Rock', '/search', '/views/pop'],
            ...['/mine/one', '/mine/mix3', '/mine/discover', '/mine/repeat', '/', '/now'],
        ];

        expect(all.map(sourceOf)).toStrictEqual([
            ...['album', 'artist', 'explore', 'search', 'view'],
            ...['list', 'mix', 'discover', 'repeat', 'other', 'other'],
        ]);
    });

    it('should obey the lock screen and the headphones', async () => {
        player.play([ONE, TWO]);
        await settle();
        expect(mediaSession.metadata).toMatchObject({ title: 'Song one', artist: 'Triana', album: 'El patio' });

        actions.get('pause')!({});
        await settle();
        expect(player.playing()).toBe(false);
        actions.get('play')!({});
        await settle();
        expect(player.playing()).toBe(true);
        actions.get('seekto')!({ seekTime: 7 });
        expect(player.time()).toBe(7);
        actions.get('nexttrack')!({});
        await settle();
        expect(player.song()).toBe(TWO);
        actions.get('previoustrack')!({});
        await settle();
        expect(player.song()).toBe(ONE);

        // Another application takes the sound
        heard().pause();
        await settle();
        expect(player.playing()).toBe(false);
    });

    it('should go back to the beginning before going to the one of before', async () => {
        player.play([ONE, TWO], 1);
        await settle();
        heard().opens(100);
        heard().reaches(10);
        player.previous();
        expect([player.song(), player.time()]).toStrictEqual([TWO, 0]);
        player.previous();
        expect(player.song()).toBe(ONE);
        player.previous();
        expect(player.song()).toBe(ONE);
        await settle();
        expect(player.playing()).toBe(true);
    });

    it('should let change what comes later', async () => {
        player.add([ONE], 'last');
        await settle();
        expect(player.playing()).toBe(true);
        player.add([TWO], 'last');
        player.add([THREE], 'next');
        expect(titles()).toStrictEqual(['one', 'three', 'two']);
        player.move(0, 2);
        expect(titles()).toStrictEqual(['three', 'two', 'one']);
        expect(player.index()).toBe(2);
        const [three, two, one] = player.queue().map(({ key }) => key);
        player.remove(three);
        player.remove(one);
        expect(titles()).toStrictEqual(['two', 'one']);
        expect(player.song()).toBe(ONE);
        player.jump(two);
        await settle();
        expect(player.song()).toBe(TWO);
        expect(player.playing()).toBe(true);
        player.jump(two);
        expect(player.playing()).toBe(false);
    });

    it('should mix what is left, and put it back', async () => {
        const songs = Array.from({ length: 30 }, (_, index) => getSong(`${index}`));
        const order = songs.map(({ id }) => id);
        player.play(songs, 3);
        player.toggleShuffle();
        expect(titles().slice(0, 4)).toStrictEqual(order.slice(0, 4));
        expect(titles()).not.toStrictEqual(order);
        expect([...titles()].sort()).toStrictEqual([...order].sort());
        player.toggleShuffle();
        expect(titles()).toStrictEqual(order);
        expect(player.index()).toBe(3);

        player.playShuffled(songs);
        expect(player.shuffle()).toBe(true);
        expect(player.index()).toBe(0);
        expect(titles()).toHaveLength(30);
        await settle();
    });

    it('should repeat all of them, or only one', async () => {
        player.play([ONE, TWO], 1);
        await settle();
        player.toggleRepeat();
        heard().ends();
        await settle();
        expect(player.song()).toBe(ONE);

        player.toggleRepeat();
        expect(player.repeat()).toBe('one');
        audios.find(({ paused }) => !paused)!.ends();
        await settle();
        expect(player.song()).toBe(ONE);
        expect(player.playing()).toBe(true);
        player.next();
        expect(player.song()).toBe(TWO);
        player.toggleRepeat();
        expect(player.repeat()).toBe('off');
        await settle();
    });

    it('should wait for the network, and go on from the same place', async () => {
        player.play([ONE]);
        await settle();
        heard().opens(100);
        heard().reaches(40);
        vi.useFakeTimers();
        const audio = heard();
        audio.breaks(2);
        await vi.advanceTimersByTimeAsync(1100);

        expect(refuse).not.toHaveBeenCalled();
        expect(player.playing()).toBe(true);
        expect(audio.paused).toBe(false);
        expect(audio.currentTime).toBe(40);
    });

    it('should jump over what can not be listened to', async () => {
        player.play([ONE, TWO]);
        await settle();
        heard().breaks(4);
        await settle();
        expect(refuse).toHaveBeenLastCalledWith('player.unknown', { title: 'Song one' });
        expect(player.song()).toBe(TWO);

        failure.mockReturnValue({ status: 404 });
        heard().breaks(4);
        expect(refuse).toHaveBeenLastCalledWith('player.gone', { title: 'Song two' });
        await settle();
        expect(player.playing()).toBe(false);
    });

    it('should go on without network with what this device keeps', async () => {
        vi.spyOn(TestBed.inject(SessionStore), 'offline').mockReturnValue(true);
        vi.spyOn(SongLoader.prototype, 'reach').mockReturnValue(0);
        const kept = new Set(['one', 'three']);
        vi.spyOn(TestBed.inject(DeviceStore), 'has').mockImplementation((id) => kept.has(id));

        player.play([TWO, ONE, THREE]);
        expect(titles()).toStrictEqual(['one', 'three']);
        await settle();
        player.add([TWO], 'next');
        player.next();
        expect(player.song()).toBe(THREE);

        // There is nothing else: it waits for the one that comes later
        kept.clear();
        player.toggleRepeat();
        player.next();
        expect(player.song()).toBe(ONE);
        player.play([TWO]);
        expect(player.song()).toBe(TWO);
    });

    it('should notice that this person can not listen anymore, although it plays from the device', async () => {
        const refresh = vi.spyOn(TestBed.inject(SessionStore), 'refresh').mockResolvedValue();
        api.songs.play.mockRejectedValue({ status: 403 });
        player.play([ONE]);
        await settle();
        heard().opens(100);
        heard().reaches(31);
        await settle();

        expect(refresh).toHaveBeenCalled();
    });

    it('should say that the session is over', async () => {
        player.play([ONE]);
        await settle();
        failure.mockReturnValue({ status: 401 });
        api.me.mockRejectedValue({ status: 401 });
        heard().breaks(4);
        await settle();

        expect(refuse).toHaveBeenCalledWith('player.closed');
        expect(player.playing()).toBe(false);
        expect(TestBed.inject(SessionStore).state()).toBe('anonymous');
    });

    it('should not say that it plays when the browser does not let it', async () => {
        audios.forEach((audio) => (audio.refuses = true));
        player.play([ONE]);
        await settle();
        expect(player.playing()).toBe(false);
    });

    it('should begin with a part, and go on with the others when they arrive', async () => {
        const songs = Array.from({ length: 30 }, (_, index) => getSong(`${index}`));
        const queue = () => player.queue().map(({ song }) => song.id);
        const ids = songs.map(({ id }) => id);
        let arrive = (_songs: Song[]) => {};
        const ask = () => new Promise<Song[]>((resolve) => (arrive = resolve));

        player.play(songs.slice(0, 10), 5);
        let all = player.complete(ask);
        expect(player.song()!.id).toBe('5');
        arrive(songs);
        await all;
        expect(queue()).toStrictEqual(ids);
        expect(player.song()!.id).toBe('5');

        // Mixed, they are mixed too
        player.playShuffled(songs.slice(0, 10));
        const [first] = queue();
        all = player.complete(ask);
        arrive(songs);
        await all;
        expect(queue()[0]).toBe(first);
        expect(queue().slice(0, 10).sort()).not.toStrictEqual(ids.slice(0, 10));
        expect(queue().sort()).toStrictEqual([...ids].sort());

        // Meanwhile, somebody plays another thing
        player.play(songs.slice(0, 10), 0, false);
        all = player.complete(ask);
        player.play([ONE]);
        arrive(songs);
        await all;
        expect(queue()).toStrictEqual(['one']);
    });

    it('should remember that it was mixed, and how it was before', async () => {
        const songs = Array.from({ length: 12 }, (_, index) => getSong(`${index}`));
        const queue = () => player.queue().map(({ song }) => song.id);

        player.playShuffled(songs);
        player.pause();
        const mixed = queue();
        await begin();
        expect(player.shuffle()).toBe(true);
        expect(queue()).toStrictEqual(mixed);
        player.toggleShuffle();
        expect(queue()).toStrictEqual(songs.map(({ id }) => id));
        // The keys of the new ones are not of any other
        player.add([ONE], 'last');
        expect(new Set(player.queue().map(({ key }) => key)).size).toBe(13);
    });

    it('should be ready to start again when it ends, also after closing it', async () => {
        player.play([ONE]);
        await settle();
        heard().opens(100);
        heard().reaches(100);
        player.next();
        expect(player.playing()).toBe(false);
        expect(JSON.parse(localStorage.getItem('surco-queue-ada')!)).toHaveProperty('time', 0);
    });

    it('should remember the queue in the device, for each person', async () => {
        player.play([ONE, TWO], 1);
        await settle();
        heard().opens(100);
        heard().reaches(30);
        player.pause();
        await begin();

        expect(player.song()).toStrictEqual(TWO);
        expect(player.time()).toBe(30);
        expect(player.playing()).toBe(false);
        player.toggle();
        await settle();
        expect(heard()).toMatchObject({ src: '/audio/two', currentTime: 30 });

        const last = heard();
        player.forget();
        // The browser tells the pause afterwards
        last.dispatchEvent(new Event('pause'));
        window.dispatchEvent(new Event('pagehide'));
        expect(player.queue()).toStrictEqual([]);
        expect(localStorage).toHaveLength(0);
        localStorage.setItem('surco-queue-ada', '{');
        await begin();
        expect(player.queue()).toStrictEqual([]);
    });
});
