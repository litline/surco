import { signal } from '@angular/core';

import { Song } from '@package';

/** An `<audio>` that plays when it is told. jsdom does not have any */
export class FakeAudio extends EventTarget {
    public src = '';
    public preload = '';
    public currentTime = 0;
    public duration = NaN;
    public paused = true;
    public ended = false;
    public error: { code: number } | null = null;
    public refuses = false;

    public load() {
        this.error = null;
        this.ended = false;
        this.paused = true;
        this.currentTime = 0;
    }

    public async play() {
        if (this.refuses) {
            throw Object.assign(new Error('Press something first'), { name: 'NotAllowedError' });
        }

        this.paused = false;
        this.ended = false;
        this.tell('play');
        this.tell('playing');
    }

    public pause() {
        if (!this.paused) {
            this.paused = true;
            // As the browsers do, a moment later
            queueMicrotask(() => this.tell('pause'));
        }
    }

    public tell(name: string) {
        this.dispatchEvent(new Event(name));
    }

    /** Knows how long it is */
    public opens(duration: number) {
        this.duration = duration;
        this.tell('durationchange');
    }

    /** Plays up to a second */
    public reaches(seconds: number, step = 1) {
        while (this.currentTime < seconds) {
            this.currentTime = Math.min(seconds, this.currentTime + step);
            this.tell('timeupdate');
        }
    }

    public ends() {
        this.ended = true;
        this.paused = true;
        this.tell('ended');
    }

    public breaks(code: number) {
        this.error = { code };
        this.paused = true;
        this.tell('error');
    }
}

/** What the screens use of the player. It does what it is told, without any sound */
export function getPlayer() {
    const song = signal<Song | undefined>(undefined);
    const playing = signal(false);
    const start = (songs: Song[], from = 0) => {
        song.set(songs[from]);
        playing.set(true);
    };

    return {
        song: song.asReadonly(),
        playing: playing.asReadonly(),
        play: vi.fn(start),
        playShuffled: vi.fn((songs: Song[]) => start(songs)),
        toggle: vi.fn(() => playing.update((now) => !now)),
        add: vi.fn(),
        complete: vi.fn(),
    };
}
