import { DOCUMENT } from '@angular/common';
import { effect, inject, Injectable, Injector } from '@angular/core';
import { Router } from '@angular/router';

import { TranslocoService } from '@jsverse/transloco';

import { Album, HabitSummary, PlaySource, Song } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { coverUrl } from '@common/functions/cover-url.function';
import { toBase64 } from '@common/functions/to-base64.function';
import { SessionStore } from '@common/stores/session.store';

import { labelOf } from '../../../music/label-of.function';

import { DeviceStore } from '../device/device.store';
import { DownloadsStore } from '../device/downloads.store';
import { songsOf } from '../device/functions/songs-of.function';
import { FAVORITES } from '../mine/favorites.const';
import { lineOf } from '../mine/habits.const';
import { MineStore } from '../mine/mine.store';
import { withAlbum } from '../music/functions/with-album.function';
import { MusicStore } from '../music/music.store';
import { carLine, ICarLine } from '../native/car-line.function';
import { sourceOfList } from '../player/functions/source-of.function';
import { PlayerStore } from '../player/player.store';

import { CarAnswer, CarMode, CarProblem, CarQuestion, ICarItem } from './car.interface';
import { hasWords, plain } from './functions/plain.function';

const SOURCES: Record<string, PlaySource> = { album: 'album', artist: 'artist', find: 'search', view: 'view' };
/** After a place: all of it, in any order. The app draws it with its own icon */
const SHUFFLED = '*';
/** The most that fits in the biggest widget */
const SHELF = 10;

class Refusal extends Error {
    constructor(public readonly problem: CarProblem) {
        super(problem);
    }
}

/** `list:discover` is of the recommendations, and `album:<id>`, of a record */
function sourceOfPlace(place: string) {
    const [kind, id = ''] = place.split(':');

    return kind === 'list' ? sourceOfList(id) : (SOURCES[kind] ?? 'other');
}

/**
 * What Android Auto shows of Surco, and what is pressed there. The car draws its own screens: it asks for what there is
 * in each place, and to play something of it.
 *
 * A place is `home`, `lists`, `downloads`, `find:<words>`, or `<kind>:<id>` of something with songs. What plays is
 * `<place>/<song>`, so that the rest of the place comes after it. Without a song, from the first one.
 *
 * The widgets of the phone ask through here too
 */
@Injectable({ providedIn: 'root' })
export class CarStore {
    private readonly api = inject(CommonTokens.API);
    private readonly device = inject(DeviceStore);
    private readonly downloads = inject(DownloadsStore);
    private readonly injector = inject(Injector);
    private readonly mine = inject(MineStore);
    private readonly music = inject(MusicStore);
    private readonly player = inject(PlayerStore);
    private readonly router = inject(Router);
    private readonly session = inject(SessionStore);
    private readonly words = inject(TranslocoService);
    private readonly window = inject(DOCUMENT).defaultView;
    private started = false;

    /** In the browser, once it is known who listens. Outside of the app of Android it does nothing */
    public start() {
        const line = carLine();

        if (!line || this.started) {
            return;
        }

        this.started = true;
        line.addEventListener('message', ({ data }) => {
            const question = JSON.parse(data) as CarQuestion;

            // What is pressed has no answer: it is of `Phone`
            if (question.id) {
                void this.answer(question).then((answer) =>
                    line.postMessage(JSON.stringify({ type: 'answer', id: question.id, ...answer })),
                );
            }
        });
        line.postMessage(JSON.stringify({ type: 'ready' }));
        effect(() => this.tellModes(line), { injector: this.injector });
    }

    /** How it plays, for the widgets of the phone */
    private tellModes(line: ICarLine) {
        const song = this.player.song();

        if (song) {
            // Without knowing the favourites, there is no heart
            const favorite = this.mine.missing() ? undefined : this.mine.isFavorite(song.id);
            const modes = { favorite, shuffle: this.player.shuffle(), repeat: this.player.repeat() };

            line.postMessage(JSON.stringify({ type: 'modes', modes }));
        }
    }

    private async answer(question: CarQuestion): Promise<CarAnswer | { error: CarProblem; text: string }> {
        try {
            this.enter();
            await this.device.known();

            return await this.work(question);
        } catch (error) {
            const problem = this.problemOf(error);

            return { error: problem, text: this.words.translate<string>(`car.problems.${problem}`) };
        }
    }

    /** Nobody can log in from the car */
    private enter() {
        const state = this.session.state();

        if (state !== 'ready') {
            throw new Refusal(state === 'anonymous' ? 'login' : state === 'error' ? 'offline' : state);
        }
    }

    private problemOf(error: unknown): CarProblem {
        const { status } = error as { status?: number };

        if (error instanceof Refusal) {
            return error.problem;
        }

        if (status === 401 || status === 403) {
            void this.session.refresh();

            return status === 401 ? 'login' : 'forbidden';
        }

        // Without a status, nobody has answered
        return status === 404 ? 'nothing' : status ? 'error' : 'offline';
    }

    private async work(question: CarQuestion): Promise<CarAnswer> {
        switch (question.type) {
            case 'browse':
                return { items: await this.browse(question.place) };
            case 'find':
                return { items: await this.find(question.text) };
            case 'cover':
                return { image: await this.cover(question.cover) };
            case 'play':
                await this.play(question.item);

                return { done: true };
            case 'say':
                await this.say(question.text.trim(), question.then);

                return { done: true };
            case 'change':
                await this.change(question.what);

                return { done: true };
            case 'now':
                await this.router.navigateByUrl('/now');

                return { done: true };
            case 'shelf': {
                const items = await this.shelf();

                // The first widget may arrive when nothing changes
                this.tellModes(carLine()!);

                return { items };
            }
        }
    }

    // What there is

    private async browse(place: string): Promise<ICarItem[]> {
        switch (place) {
            case 'home':
                // As in the app: without network, the first screen is what plays without it
                return this.session.offline() ? this.kept() : this.home();
            case 'lists':
                return this.lists();
            case 'downloads':
                return this.kept();
            default:
                return this.showSongs(place, await this.songsIn(place));
        }
    }

    private async home(): Promise<ICarItem[]> {
        const { views, habits, recent, latest } = await this.api.home();
        const group = (key: string) => this.words.translate<string>(`home.${key}`);

        return [
            ...views.map(({ id, name, text, coverId }) => ({
                ...{ id: `view:${id}`, title: name, text, cover: coverId, opens: true },
                group: group('views'),
            })),
            ...habits.map((habit) => ({
                ...{ id: `list:${habit.id}`, title: this.words.translate<string>(`mine.habits.${habit.id}`) },
                ...{ text: this.lineOf(habit), cover: habit.coverId, opens: true },
                group: group('habits'),
            })),
            ...recent.map((album) => ({ ...this.showAlbum(album), group: group('recent') })),
            ...latest.map((album) => ({ ...this.showAlbum(album), group: group('latest') })),
        ];
    }

    private lineOf(habit: HabitSummary) {
        const { key, params } = lineOf(habit);

        return this.words.translate<string>(key, params);
    }

    /** What is one press away in the phone. Each one plays */
    private async shelf(): Promise<ICarItem[]> {
        await this.mine.load();

        const favorites = this.mine.favorites();
        const own: ICarItem[] =
            favorites && (!this.session.offline() || this.device.find(`list:${FAVORITES}`))
                ? [{ id: `list:${FAVORITES}`, title: this.words.translate<string>('mine.favorites'), text: this.count(favorites) }]
                : [];
        const all = new Map([...own, ...(await this.lately())].map((item) => [item.id, item]));

        return [...all.values()].slice(0, SHELF).map(({ id, title, text, cover, opens }) => ({
            ...{ title, text, cover },
            id: opens || id === `list:${FAVORITES}` ? `${id}/` : id,
        }));
    }

    private async lately(): Promise<ICarItem[]> {
        if (this.session.offline()) {
            return this.kept().filter(({ id }) => !id.endsWith(`/${SHUFFLED}`));
        }

        const { recent, latest } = await this.api.home();

        return [...recent, ...latest].map((album) => this.showAlbum(album));
    }

    private async lists(): Promise<ICarItem[]> {
        await this.mine.load();

        return this.mine
            .lists()
            .filter(({ id }) => !this.session.offline() || this.device.find(`list:${id}`))
            .map(({ id, name, tracks, coverId }) => ({
                ...{ id: `list:${id}`, title: name, cover: coverId, opens: true },
                text: tracks === undefined ? undefined : this.count(tracks),
            }));
    }

    /** What was downloaded. The loose songs go after what has many */
    private kept(): ICarItem[] {
        const all = this.device.collections();

        return [
            ...all.flatMap((one) =>
                one.kind === 'song'
                    ? []
                    : {
                          ...{ id: one.id, title: this.downloads.nameOf(one), opens: true },
                          text: one.kind === 'album' ? one.detail.artist.name : this.count(songsOf(one).length),
                          cover: one.detail.coverId ?? songsOf(one).find(({ album }) => album.coverId)?.album.coverId,
                      },
            ),
            ...this.showSongs('downloads', this.loose()).map((item) => ({
                ...item,
                group: this.words.translate<string>('downloads.songs'),
            })),
        ];
    }

    private async find(text: string): Promise<ICarItem[]> {
        const { artists, albums, songs } = await this.search(text);
        const group = (key: string) => this.words.translate<string>(key);

        return [
            ...artists.map(({ id, name, detail, photoId }) => ({
                ...{ id: `artist:${id}`, title: labelOf({ name, detail }), cover: photoId, opens: true },
                group: group('artists.title'),
            })),
            ...albums.map((album) => ({ ...this.showAlbum(album), group: group('albums.title') })),
            ...this.showSongs(`find:${text}`, songs, false).map((item) => ({ ...item, group: group('search.songs') })),
        ];
    }

    private showAlbum({ id, title, artist, coverId }: Album): ICarItem {
        return { id: `album:${id}`, title, text: artist.name, cover: coverId, opens: true };
    }

    private showSongs(place: string, songs: Song[], shuffles = songs.length > 1): ICarItem[] {
        const items: ICarItem[] = songs.map(({ id, title, artists, album }) => ({
            ...{ id: `${place}/${id}`, title, cover: album.coverId },
            text: artists.map(({ name }) => name).join(', '),
        }));

        return shuffles
            ? [{ id: `${place}/${SHUFFLED}`, title: this.words.translate<string>('player.shuffle') }, ...items]
            : items;
    }

    private count(count: number) {
        return this.words.translate<string>(count === 1 ? 'albums.song' : 'albums.songs', { count });
    }

    private async cover(id: string) {
        const response = await this.window!.fetch(coverUrl(encodeURIComponent(id))!);

        if (!response.ok) {
            throw new Refusal('nothing');
        }

        return toBase64(await response.arrayBuffer());
    }

    // The songs of each place

    private async songsIn(place: string): Promise<Song[]> {
        const [kind, ...rest] = place.split(':');
        const id = rest.join(':');

        switch (kind) {
            case 'album':
                return withAlbum(await this.music.ask.album(id));
            case 'view':
                return (await this.music.ask.view(id)).songs;
            case 'list':
                return (await this.music.ask.list(id)).songs;
            case 'artist':
                return (await this.api.songs.list({ artists: [id] }, 'released')).songs;
            case 'find':
                return (await this.search(id)).songs;
            case 'downloads':
                return this.loose();
            default:
                throw new Refusal('nothing');
        }
    }

    private loose() {
        return this.device.collections().flatMap((one) => (one.kind === 'song' ? [one.detail] : []));
    }

    /** Without network, only what plays without it */
    private async search(text: string) {
        if (!this.session.offline()) {
            return this.api.search(text);
        }

        const songs = [...this.device.kept().values()].map(({ song }) => song);

        return {
            artists: [],
            albums: [],
            songs: songs.filter(({ title, album, artists }) =>
                hasWords([title, album.title, ...artists.map(({ name }) => name)].join(' '), text),
            ),
        };
    }

    // What is pressed, or said

    private async play(item: string) {
        const at = item.lastIndexOf('/');
        const song = item.slice(at + 1);
        const place = item.slice(0, at);
        const songs = await this.songsIn(place);

        if (song === SHUFFLED) {
            this.playAll(songs, sourceOfPlace(place), true);
        } else {
            // It may have been retired since the car asked for it
            const start = songs.findIndex(({ id }) => id === song);

            this.playAll(songs, sourceOfPlace(place), false, Math.max(0, start));
        }
    }

    private playAll(songs: Song[], source: PlaySource, shuffle = false, start = 0) {
        if (!songs.length) {
            throw new Refusal('nothing');
        }

        if (shuffle) {
            this.player.playShuffled(songs, source);
        } else {
            this.player.play(songs, start, false, source);
        }
    }

    /**
     * Nobody can choose from a list while driving: it plays the best one. First what is called exactly like that, and
     * then the biggest thing that has those words
     */
    private async say(text: string, then?: 'next' | 'previous') {
        if (!text) {
            return this.anything(then);
        }

        const { artists, albums, songs } = await this.search(text);
        const places = [
            ...this.mine.lists().map(({ id, name }) => ({ place: `list:${id}`, name, own: true })),
            ...artists.map(({ id, name }) => ({ place: `artist:${id}`, name, own: false })),
            ...albums.map(({ id, title }) => ({ place: `album:${id}`, name: title, own: false })),
        ];
        const exact = places.find(({ name }) => plain(name) === plain(text));
        const song = songs.findIndex(({ title }) => plain(title) === plain(text));
        const place = exact ?? (song < 0 ? (places.find(({ own }) => !own) ?? undefined) : undefined);

        if (place) {
            this.playAll(await this.songsIn(place.place), sourceOfPlace(place.place));
        } else {
            this.playAll(songs, 'search', false, Math.max(0, song));
        }
    }

    private async change(what: CarMode) {
        const song = this.player.song();

        if (!song) {
            throw new Refusal('nothing');
        }

        switch (what) {
            case 'favorite':
                await this.mine.load();

                return this.mine.toggleFavorite(song);
            case 'repeat':
                return this.player.toggleRepeat();
            case 'shuffle':
                return this.player.toggleShuffle();
        }
    }

    /**
     * What was playing, or the one at its side. Without it, the favourites and, without any, what is new or what there
     * is here
     */
    private async anything(then?: 'next' | 'previous') {
        if (this.player.song()) {
            if (then) {
                this.player[then]();
            }

            if (!this.player.playing()) {
                this.player.toggle();
            }

            return;
        }

        const favorites = this.mine.favorites() ? await this.songsIn(`list:${FAVORITES}`).catch(() => []) : [];

        if (favorites.length) {
            this.playAll(favorites, 'list', true);
        } else if (this.session.offline()) {
            this.playAll([...this.device.kept().values()].map(({ song }) => song), 'other', true);
        } else {
            const { recent, latest } = await this.api.home();
            const [album] = [...recent, ...latest];

            this.playAll(album ? await this.songsIn(`album:${album.id}`) : [], 'album');
        }
    }
}
