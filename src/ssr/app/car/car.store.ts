import { DOCUMENT } from '@angular/common';
import { inject, Injectable } from '@angular/core';

import { TranslocoService } from '@jsverse/transloco';

import { Album, Song } from '@package';

import { CommonTokens } from '@common/common.tokens';
import { coverUrl } from '@common/functions/cover-url.function';
import { toBase64 } from '@common/functions/to-base64.function';
import { SessionStore } from '@common/stores/session.store';

import { DeviceStore } from '../device/device.store';
import { DownloadsStore } from '../device/downloads.store';
import { songsOf } from '../device/functions/songs-of.function';
import { FAVORITES } from '../mine/favorites.const';
import { MineStore } from '../mine/mine.store';
import { withAlbum } from '../music/functions/with-album.function';
import { MusicStore } from '../music/music.store';
import { carLine } from '../native/car-line.function';
import { PlayerStore } from '../player/player.store';

import { CarAnswer, CarProblem, CarQuestion, ICarItem } from './car.interface';
import { hasWords, plain } from './functions/plain.function';

/** After a place: all of it, in any order. The app draws it with its own icon */
const SHUFFLED = '*';

class Refusal extends Error {
    constructor(public readonly problem: CarProblem) {
        super(problem);
    }
}

/**
 * What Android Auto shows of Surco, and what is pressed there. The car draws its own screens: it asks for what there is
 * in each place, and to play something of it.
 *
 * A place is `home`, `lists`, `downloads`, `find:<words>`, or `<kind>:<id>` of something with songs. What plays is
 * `<place>/<song>`, so that the rest of the place comes after it
 */
@Injectable({ providedIn: 'root' })
export class CarStore {
    private readonly api = inject(CommonTokens.API);
    private readonly device = inject(DeviceStore);
    private readonly downloads = inject(DownloadsStore);
    private readonly mine = inject(MineStore);
    private readonly music = inject(MusicStore);
    private readonly player = inject(PlayerStore);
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
                await this.say(question.text.trim());

                return { done: true };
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
            ...habits.map(({ id, coverId }) => ({
                ...{ id: `list:${id}`, title: this.words.translate<string>(`mine.habits.${id}`), cover: coverId },
                ...{ text: this.words.translate<string>(`mine.habits.${id}Text`), opens: true },
                group: group('habits'),
            })),
            ...recent.map((album) => ({ ...this.showAlbum(album), group: group('recent') })),
            ...latest.map((album) => ({ ...this.showAlbum(album), group: group('latest') })),
        ];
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
            ...artists.map(({ id, name, photoId }) => ({
                ...{ id: `artist:${id}`, title: name, cover: photoId, opens: true },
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
        const songs = await this.songsIn(item.slice(0, at));

        if (song === SHUFFLED) {
            this.playAll(songs, true);
        } else {
            // It may have been retired since the car asked for it
            this.playAll(songs, false, Math.max(0, songs.findIndex(({ id }) => id === song)));
        }
    }

    private playAll(songs: Song[], shuffle = false, start = 0) {
        if (!songs.length) {
            throw new Refusal('nothing');
        }

        if (shuffle) {
            this.player.playShuffled(songs);
        } else {
            this.player.play(songs, start, false);
        }
    }

    /**
     * Nobody can choose from a list while driving: it plays the best one. First what is called exactly like that, and
     * then the biggest thing that has those words
     */
    private async say(text: string) {
        if (!text) {
            return this.anything();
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
            this.playAll(await this.songsIn(place.place));
        } else {
            this.playAll(songs, false, Math.max(0, song));
        }
    }

    /** What was playing. Without it, the favourites and, without any, what is new or what there is here */
    private async anything() {
        if (this.player.song()) {
            if (!this.player.playing()) {
                this.player.toggle();
            }

            return;
        }

        const favorites = this.mine.favorites() ? await this.songsIn(`list:${FAVORITES}`).catch(() => []) : [];

        if (favorites.length) {
            this.playAll(favorites, true);
        } else if (this.session.offline()) {
            this.playAll([...this.device.kept().values()].map(({ song }) => song), true);
        } else {
            const { recent, latest } = await this.api.home();
            const [album] = [...recent, ...latest];

            this.playAll(album ? await this.songsIn(`album:${album.id}`) : []);
        }
    }
}
