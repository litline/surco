import { DOCUMENT } from '@angular/common';
import { computed, effect, inject, Injectable, InjectionToken, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';

import { PlaySource, Song } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { coverUrl } from '@common/functions/cover-url.function';
import { FeedbackService } from '@common/services/feedback.service';
import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../device/device.store';

import { Phone } from '../native/phone.service';

import { AudioSource } from './audio-source.service';
import { ILockScreenActions, listenToLockScreen, placeInLockScreen, showInLockScreen } from './functions/lock-screen.function';
import { shuffled } from './functions/shuffled.function';
import { sourceOf } from './functions/source-of.function';
import { LoaderService } from './loader.service';

export const AUDIO = new InjectionToken<() => HTMLAudioElement>('AUDIO', {
    providedIn: 'root',
    factory: () => () => new Audio(),
});

export type Repeat = 'off' | 'all' | 'one';

export interface IQueued {
    /** The same song can be twice. It also says in which order they were before mixing them */
    key: number;
    song: Song;
    from: PlaySource;
}

interface ISaved {
    songs: Song[];
    index: number;
    time: number;
    repeat: Repeat;
    /** Which place had each song before mixing them. Only when they are mixed */
    order?: number[];
    /** Where each one was chosen */
    from?: PlaySource[];
}

/** Songs that are brought whole before they are needed */
const AHEAD = 2;
/** Seconds before the end to prepare the next one */
const PREPARE = 20;
/**
 * Android takes the network away from who is silent, also for an instant: there, the next one starts a little before the
 * end of the current one. Anywhere else they go one after the other
 */
const OVERLAP = 0.6;
/** Going back in the first seconds is going to the one of before */
const RESTART = 3;
/** Seconds that make it count as listened to, or half of a short one */
const LISTENED = 30;
/** In a row, before giving up */
const MOST_FAILURES = 3;
const AGAIN = 1000;
const SAVE_EVERY = 5000;
/** `MediaError.MEDIA_ERR_NETWORK`, which jsdom does not have */
const NETWORK = 2;

/** What is playing, and what comes later. It goes on while the screens change */
@Injectable({ providedIn: 'root' })
export class PlayerStore {
    private readonly api = inject(CommonTokens.API);
    private readonly device = inject(DeviceStore);
    private readonly feedback = inject(FeedbackService);
    private readonly session = inject(SessionStore);
    private readonly source = inject(AudioSource);
    private readonly phone = inject(Phone);
    private readonly router = inject(Router);
    private readonly create = inject(AUDIO);
    private readonly document = inject(DOCUMENT);
    private readonly window = this.document.defaultView;
    private readonly lockScreen = this.window?.navigator.mediaSession as MediaSession | undefined;
    private readonly overlap = /Android/i.test(this.window?.navigator.userAgent ?? '') ? OVERLAP : 0;
    private readonly loader = inject(LoaderService);
    private readonly tabs = typeof BroadcastChannel === 'undefined' ? undefined : new BroadcastChannel('surco-player');

    private audios: HTMLAudioElement[] = [];
    /** Which one is heard */
    private turn = 0;
    /** What each one has, by its key */
    private readonly loaded: (number | undefined)[] = [];
    private keys = 0;
    private heard = 0;
    private counted = false;
    /** Changing to another one: a pause now is ours */
    private changing = false;
    private before = 0;
    private failures = 0;
    /** How many times something else has begun */
    private begun = 0;
    private saved = 0;

    private readonly items = signal<IQueued[]>([]);
    private readonly place = signal(0);
    private readonly wants = signal(false);
    private readonly silent = signal(false);
    private readonly second = signal(0);
    private readonly length = signal(0);
    private readonly arrived = signal(0);
    private readonly mixed = signal(false);
    private readonly repeats = signal<Repeat>('off');

    public readonly queue = this.items.asReadonly();
    public readonly index = this.place.asReadonly();
    public readonly current = computed(() => this.items()[this.place()] as IQueued | undefined);
    public readonly song = computed(() => this.current()?.song);
    /** The ones at both sides of it, as the buttons find them. When everything repeats, the row is a ring */
    public readonly previousOne = computed(() => this.beside(this.place() - 1, this.repeats() === 'all'));
    public readonly nextOne = computed(() => this.beside(this.place() + 1, this.repeats() !== 'off'));
    /** Somebody pressed play. The sound may not have arrived yet */
    public readonly playing = this.wants.asReadonly();
    public readonly waiting = computed(() => this.wants() && this.silent());
    public readonly time = this.second.asReadonly();
    public readonly duration = computed(() => this.length() || (this.song()?.duration ?? 0));
    /** Seconds that are already here */
    public readonly buffer = computed(() => this.arrived() * this.duration());
    public readonly shuffle = this.mixed.asReadonly();
    public readonly repeat = this.repeats.asReadonly();
    /** Why there is no sound, when it is not a matter of a moment */
    public readonly problem = computed(() => {
        const state = this.loader.state();

        if (!this.waiting()) {
            return undefined;
        }

        return state === 'blocked' || state === 'offline' || state === 'unavailable'
            ? state
            : this.loader.relayed()
              ? 'slow'
              : undefined;
    });

    constructor() {
        // The app of Android has no lock screen of the browser
        effect(() => {
            this.song();
            this.wants();
            this.duration();
            untracked(() => this.tellPhone());
        });
    }

    /** In the browser, once it is known who listens */
    public start() {
        if (this.audios.length) {
            return;
        }

        this.audios = [this.create(), this.create()];
        this.audios.forEach((audio, index) => this.listen(audio, index));
        this.source.serve(this.loader);
        // Safari only lets play what was touched, each `<audio>` apart: with the screen off, the next song would not
        // begin. Loading nothing is enough
        this.document.addEventListener(
            'click',
            () => this.audios.forEach((audio) => audio.src || audio.load()),
            { once: true, capture: true },
        );

        // iOS 26 leaves without sound what a web app of its home screen had before leaving (WebKit 295518)
        if ((this.window?.navigator as { standalone?: boolean } | undefined)?.standalone) {
            this.document.addEventListener('visibilitychange', () => {
                if (!this.document.hidden && !this.wants()) {
                    this.loaded.fill(undefined);
                }
            });
        }

        const actions: ILockScreenActions = {
            play: () => this.resume(),
            pause: () => this.pause(),
            previous: () => this.previous(),
            next: () => this.next(),
            seek: (seconds) => this.seek(seconds),
        };

        listenToLockScreen(this.lockScreen, actions);

        if (this.phone.here) {
            this.phone.onPress(({ action, seconds }) => actions[action](seconds ?? 0));
        }

        // Two tabs at once are only noise
        this.tabs?.addEventListener('message', () => this.pause());
        this.window?.addEventListener('online', () => this.loader.wake());
        this.window?.addEventListener('pagehide', () => this.save());
        this.restore();
    }

    /** These songs, from one of them. `source`: when they are not of the screen that is open */
    public play(all: Song[], start = 0, shuffle = this.mixed(), source = this.here()) {
        if (!all.length) {
            return;
        }

        this.leave();

        // Without network, only what is here. If there is nothing, it waits
        const here = all.filter((song) => this.reachable(song));
        const songs = here.length ? here : all;
        const from = Math.max(0, songs.indexOf(all[start]));

        this.start();
        const items = songs.map((song) => ({ key: ++this.keys, song, from: source }));
        const first = items[from];

        this.mixed.set(shuffle);
        this.items.set(shuffle ? [first, ...shuffled(items.filter((one) => one !== first))] : items);
        this.failures = 0;
        this.begun++;
        this.go(shuffle ? 0 : from);
    }

    /** What has just begun was only a part. The others arrive later, so nobody waits for them to hear something */
    public async complete(ask: () => Promise<Song[]>) {
        const { begun } = this;
        const from = this.current()?.from ?? 'other';
        const songs = await ask();

        // Something else plays now
        if (begun !== this.begun) {
            return;
        }

        const known = new Set(this.items().map(({ song }) => song.id));
        const items = songs.filter(({ id }) => !known.has(id)).map((song) => ({ key: ++this.keys, song, from }));

        this.items.update((queue) => {
            const next = this.place() + 1;

            // Mixed, any of them can be the next one
            return this.mixed()
                ? [...queue.slice(0, next), ...shuffled([...queue.slice(next), ...items])]
                : [...queue, ...items];
        });
        this.prepare();
        this.save();
    }

    /** All of them in any order, also the first one */
    public playShuffled(songs: Song[], source?: PlaySource) {
        this.play(songs, Math.floor(Math.random() * songs.length), true, source);
    }

    public toggle() {
        if (this.wants()) {
            this.pause();
        } else {
            this.resume();
        }
    }

    public pause() {
        this.wants.set(false);
        this.audios.forEach((audio) => audio.pause());
        this.save();
    }

    public next() {
        this.failures = 0;
        this.leave();
        this.advance(true);
    }

    public previous() {
        const last = this.items().length - 1;

        if (this.second() > RESTART || (!this.place() && this.repeats() !== 'all')) {
            this.seek(0);
        } else if (last >= 0) {
            this.go(this.place() ? this.place() - 1 : last);
        }
    }

    /** With a finger, to the one that it has seen coming: never to the beginning of the same one */
    public slide(side: 'next' | 'previous') {
        const to = side === 'next' ? this.nextOne() : this.previousOne();

        if (to) {
            this.failures = 0;
            this.jump(to.key);
        }
    }

    public seek(seconds: number) {
        const audio = this.audios[this.turn];

        if (audio && this.current()) {
            audio.currentTime = seconds;
            this.before = seconds;
            this.second.set(seconds);
            this.showPlace();
        }
    }

    /** One of the queue */
    public jump(key: number) {
        const index = this.items().findIndex((one) => one.key === key);

        if (index === this.place()) {
            this.toggle();
        } else if (index >= 0) {
            this.leave();
            this.go(index);
        }
    }

    /** After the current one, or at the end */
    public add(songs: Song[], where: 'last' | 'next') {
        if (!this.items().length) {
            this.play(songs, 0, false);
            return;
        }

        const from = this.here();
        const items = songs.map((song) => ({ key: ++this.keys, song, from }));
        const at = where === 'next' ? this.place() + 1 : this.items().length;

        this.items.update((queue) => [...queue.slice(0, at), ...items, ...queue.slice(at)]);
        this.prepare();
        this.save();
    }

    public remove(key: number) {
        const index = this.items().findIndex((one) => one.key === key);

        // The one that plays stays: for the others there is `next`
        if (index >= 0 && index !== this.place()) {
            this.items.update((queue) => queue.filter((one) => one.key !== key));
            this.place.update((place) => (index < place ? place - 1 : place));
            this.prepare();
            this.save();
        }
    }

    public move(from: number, to: number) {
        const { key } = this.current()!;

        this.items.update((queue) => {
            const moved = [...queue];

            moved.splice(to, 0, ...moved.splice(from, 1));

            return moved;
        });
        this.place.set(this.items().findIndex((one) => one.key === key));
        this.prepare();
        this.save();
    }

    /** Mixes what is left. Without it, everything goes back to where it was */
    public toggleShuffle() {
        const current = this.current();

        this.mixed.update((mixed) => !mixed);

        if (!current) {
            return;
        }

        const heard = this.items().slice(0, this.place() + 1);
        const items = this.mixed()
            ? [...heard, ...shuffled(this.items().slice(this.place() + 1))]
            : [...this.items()].sort((one, other) => one.key - other.key);

        this.items.set(items);
        this.place.set(items.indexOf(current));
        this.prepare();
        this.save();
    }

    public toggleRepeat() {
        this.repeats.update((now) => (now === 'off' ? 'all' : now === 'all' ? 'one' : 'off'));
        this.prepare();
        this.save();
    }

    /** Nobody listens here anymore: nothing of it stays in the device */
    public forget() {
        this.pause();
        this.items.set([]);
        this.loader.want([]);
        this.save();
    }

    private here() {
        return sourceOf(this.router.url);
    }

    /** Somebody wants another one, and this one had begun. How many times says whether what is proposed is liked */
    private leave() {
        const current = this.current();

        if (current && this.wants() && this.heard && !this.counted) {
            this.counted = true;
            this.api.songs.play(current.song.id, { from: current.from, skipped: true }).catch(() => {});
        }
    }

    private beside(index: number, ring: boolean) {
        const items = this.items();

        return items[index] ?? (ring && items.length > 1 ? items.at(index < 0 ? -1 : 0) : undefined);
    }

    private resume() {
        const current = this.current();

        if (!current) {
            return;
        }

        if (this.loaded[this.turn] === current.key && !this.audios[this.turn].error) {
            this.sound();
        } else {
            void this.load(this.second());
        }
    }

    /** Starts one of the queue from its beginning */
    private go(index: number, overlapped = false) {
        const other = 1 - this.turn;
        const { key } = this.items()[index];

        if (!overlapped) {
            this.audios[this.turn].pause();
        }

        // The other one already has it, when it was prepared
        this.turn = this.loaded[other] === key || overlapped ? other : this.turn;
        this.place.set(index);
        this.second.set(0);
        this.length.set(0);
        this.arrived.set(0);
        this.heard = 0;
        this.before = 0;
        this.counted = false;
        void this.load(0);
    }

    private async load(from: number) {
        const { key, song } = this.current()!;
        const audio = this.audios[this.turn];

        this.changing = true;
        this.wants.set(true);
        this.silent.set(true);
        this.bring();
        showInLockScreen(this.lockScreen, song, this.document.location.origin);

        try {
            if (this.loaded[this.turn] !== key || audio.error) {
                await this.put(this.turn, { key, song });
            }

            // Something else was pressed meanwhile
            if (this.current()?.key !== key) {
                return;
            }

            if (Math.abs(audio.currentTime - from) > 0.01) {
                audio.currentTime = from;
            }

            if (this.wants()) {
                this.sound();
            }
        } catch {
            if (this.current()?.key === key) {
                this.fail();
            }
        }
    }

    private async put(turn: number, { key, song }: Omit<IQueued, 'from'>) {
        this.loaded[turn] = key;
        const address = await this.source.of(song.id, this.loader);

        if (this.loaded[turn] === key) {
            this.audios[turn].src = address;
            this.audios[turn].load();
        }
    }

    private sound() {
        this.changing = false;
        this.wants.set(true);
        this.tabs?.postMessage('playing');
        this.audios[this.turn].play().catch(({ name }: Error) => {
            // The browser wants somebody to press something first. Any other reason arrives as an event
            if (name === 'NotAllowedError') {
                this.wants.set(false);
            }
        });
    }

    private listen(audio: HTMLAudioElement, index: number) {
        const on = (name: string, work: () => void) =>
            audio.addEventListener(name, () => index === this.turn && this.current() && work());

        audio.preload = 'auto';
        on('playing', () => {
            this.silent.set(false);
            this.failures = 0;
            this.showPlace();
        });
        on('waiting', () => this.silent.set(true));
        on('durationchange', () => this.length.set(Number.isFinite(audio.duration) ? audio.duration : 0));
        on('timeupdate', () => this.tick(audio));
        on('ended', () => this.advance(false));
        // Another application has taken the sound, or the headphones were taken off
        on('pause', () => {
            if (audio.paused && !audio.ended && !audio.error && !this.changing) {
                this.wants.set(false);
            }
        });
        on('play', () => this.wants.set(true));
        on('error', () => this.fail());
    }

    private tick(audio: HTMLAudioElement) {
        const { currentTime: now } = audio;
        const step = now - this.before;
        const left = this.duration() - now;

        this.before = now;
        this.second.set(now);
        this.arrived.set(this.loader.reach(this.song()!.id, this.duration() ? now / this.duration() : 0));
        // What is jumped over is not listened to
        this.heard += step > 0 && step < 2 ? step : 0;

        if (!this.counted && this.duration() && this.heard >= Math.min(LISTENED, this.duration() / 2)) {
            this.counted = true;
            // It is only to know what people like: it does not matter if one is lost
            const { song, from } = this.current()!;

            this.api.songs.play(song.id, { from }).catch(({ status }: { status?: number }) => {
                // What is kept here would go on playing for whoever can not listen anymore
                if (status === 401 || status === 403) {
                    void this.session.refresh();
                }
            });
        }

        if (Date.now() - this.saved > SAVE_EVERY) {
            this.save();
        }

        const next = this.following();

        if (next !== undefined && left < PREPARE) {
            const item = this.items()[next];

            if (this.loaded[1 - this.turn] !== item.key && item.key !== this.current()!.key) {
                void this.put(1 - this.turn, item).catch(() => (this.loaded[1 - this.turn] = undefined));
            }

            if (this.overlap && left < this.overlap && item.key !== this.current()!.key) {
                this.go(next, true);
            }
        }
    }

    /** Which one plays when this one ends */
    private following() {
        if (this.repeats() === 'one') {
            return this.place();
        }

        const items = this.items();
        const { length } = items;
        const place = this.place();
        const later = Array.from({ length: length - 1 }, (_, step) => place + 1 + step)
            .filter((index) => this.repeats() === 'all' || index < length)
            .map((index) => index % length);
        const next = later.find((index) => this.reachable(items[index].song)) ?? later[0];

        // Alone, and repeating all of it
        return next ?? (this.repeats() === 'all' ? place : undefined);
    }

    /** Without network there is no need to wait for one that is not here, when there are others that are */
    private reachable({ id }: Song) {
        return !this.session.offline() || this.device.has(id) || this.loader.reach(id, 0) === 1;
    }

    private advance(asked: boolean) {
        const last = this.place() + 1 >= this.items().length;
        const next = asked && this.repeats() === 'one' ? (last ? 0 : this.place() + 1) : this.following();

        if (next === undefined) {
            // The end: ready to start again
            this.pause();
            this.seek(0);
            this.save();
        } else if (this.items().length) {
            this.go(next);
        }
    }

    private fail() {
        const { song } = this.current()!;
        const audio = this.audios[this.turn];
        const { status, code } = (this.loader.failureOf(song.id) ?? {}) as { status?: number; code?: string };

        this.loaded[this.turn] = undefined;

        if (status === 401 || status === 403) {
            this.wants.set(false);
            this.feedback.refuse('player.closed');
            void this.session.refresh();
            return;
        }

        const gone = status === 404 || code === 'NOT_FOUND';

        // Without network, or the worker was stopped in the middle: the same place, again. When nothing has arrived yet,
        // Chrome says that it can not read it
        if (!gone && (!audio.error || audio.error.code === NETWORK || !this.loader.reach(song.id, 0))) {
            const { key } = this.current()!;

            setTimeout(() => this.wants() && this.current()?.key === key && void this.load(this.second()), AGAIN);
            return;
        }

        this.feedback.refuse(gone ? 'player.gone' : 'player.unknown', { title: song.title });
        this.failures++;

        if (this.failures < MOST_FAILURES && this.following() !== undefined && this.repeats() !== 'one') {
            this.advance(true);
        } else {
            this.pause();
        }
    }

    /** What comes later has changed */
    private prepare() {
        const next = this.following();
        const key = next === undefined ? undefined : this.items()[next]?.key;

        if (this.loaded[1 - this.turn] !== key) {
            this.loaded[1 - this.turn] = undefined;
        }

        if (this.wants()) {
            this.bring();
        }
    }

    private bring() {
        const items = this.items();
        const songs = Array.from({ length: AHEAD + 1 }, (_, step) => {
            const index = this.place() + step;

            return items[this.repeats() === 'all' ? index % items.length : index]?.song;
        }).filter((song) => song !== undefined);
        const wanted = songs.map(({ id }) => id);

        this.device.meet(songs);
        this.loader.want(wanted);
        this.source.keep(wanted);
    }

    private showPlace() {
        placeInLockScreen(this.lockScreen, this.second(), this.duration());
        this.tellPhone();
    }

    private tellPhone() {
        const song = this.song();

        this.phone.play(
            song && {
                title: song.title,
                artist: song.artists.map(({ name }) => name).join(', '),
                album: song.album.title,
                playing: this.wants(),
                position: this.second(),
                duration: this.duration(),
            },
            song?.album.coverId ? coverUrl(song.album.coverId, 'large') : undefined,
        );
    }

    private key() {
        return `surco-queue-${this.session.me()?.id}`;
    }

    private save() {
        this.saved = Date.now();

        if (!this.session.me()) {
            return;
        }

        // Pausing is noticed later, when everything could be already forgotten
        if (!this.items().length) {
            this.window?.localStorage.removeItem(this.key());
            return;
        }

        const saved: ISaved = {
            songs: this.items().map(({ song }) => song),
            index: this.place(),
            time: this.second(),
            repeat: this.repeats(),
            from: this.items().map(({ from }) => from),
            order: this.mixed() ? this.items().map(({ key }) => key) : undefined,
        };

        try {
            this.window?.localStorage.setItem(this.key(), JSON.stringify(saved));
        } catch {
            // No room for it. It is only a comfort
        }
    }

    /** What was playing the last time, without starting it */
    private restore() {
        try {
            const saved = JSON.parse(this.window?.localStorage.getItem(this.key()) ?? 'null') as ISaved | null;

            if (saved?.songs.length && !this.items().length) {
                const { order, from } = saved;

                this.items.set(
                    saved.songs.map((song, index) => ({
                        ...{ key: order?.[index] ?? index + 1, song, from: from?.[index] ?? 'other' },
                    })),
                );
                this.keys = Math.max(...this.items().map(({ key }) => key));
                this.mixed.set(!!order);
                this.place.set(Math.min(saved.index, saved.songs.length - 1));
                this.second.set(saved.time);
                this.repeats.set(saved.repeat);
            }
        } catch {
            // It is not as we write it
        }
    }
}
