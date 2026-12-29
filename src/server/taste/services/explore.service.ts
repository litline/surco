import { inject, injectable } from 'inversify';

import { Explore } from '../../../package';

import {
    IArtistService,
    IHabitService,
    IMusicService,
    ISongService,
} from '../../music/interfaces/music.service.interface';
import { MusicTokens } from '../../music/music.tokens';

import { addTo } from '../functions/vectors.function';
import { IMap, IMapSong } from '../interfaces/map.interface';
import { IExploreService, ITasteService } from '../interfaces/taste.service.interface';
import { TasteTokens } from '../taste.tokens';

/** Of each kind, to begin with something */
const WAYS = 16;
const ARTISTS = 6;

/** The screen to find something new: what may be liked, and where to begin without asking for anything */
@injectable()
export class ExploreService implements IExploreService {
    constructor(
        @inject(TasteTokens.ITasteService) private readonly taste: ITasteService,
        @inject(MusicTokens.IHabitService) private readonly habits: Pick<IHabitService, 'suggested'>,
        @inject(MusicTokens.IMusicService) private readonly music: Pick<IMusicService, 'albums'>,
        @inject(MusicTokens.IArtistService) private readonly artists: Pick<IArtistService, 'some'>,
        @inject(MusicTokens.ISongService) private readonly songs: Pick<ISongService, 'available'>,
    ) {}

    public async explore(userId: string): Promise<Explore> {
        const [suggestions, map, lists, albums] = await Promise.all([
            this.taste.of(userId),
            this.taste.map(),
            this.habits.suggested(userId),
            this.music.albums(),
        ]);
        const artists = await this.artists.some([
            ...new Set([...suggestions.artists, ...suggestions.because.flatMap((one) => [one.artist, ...one.artists])]),
        ]);
        const albumOf = new Map(albums.map((album) => [album.id, album]));
        const artistOf = new Map(artists.map((artist) => [artist.id, artist]));
        const known = <T>(ids: string[], from: Map<string, T>) => ids.flatMap((id) => from.get(id) ?? []);
        const { genres, decades, heard, songs } = suggestions;

        return {
            lists,
            albums: known(suggestions.albums, albumOf),
            because: suggestions.because.flatMap(({ artist, artists: others }) =>
                known([artist], artistOf).map(({ id, name }) => ({ artist: { id, name }, artists: known(others, artistOf) })),
            ),
            ways: {
                genres: waysOf(map, (song) => song.genres, genres.map(({ word }) => word)),
                moods: waysOf(map, (song) => song.moods, []),
                decades: waysOf(map, ({ decade }) => (decade ? [decade] : []), []).sort(
                    (one, other) => one.word - other.word,
                ),
            },
            ...(heard && {
                taste: {
                    artists: known(suggestions.artists, artistOf)
                        .slice(0, ARTISTS)
                        .map(({ id, name }) => ({ id, name })),
                    genres,
                    decades,
                    heard,
                    songs,
                },
            }),
        };
    }

    public async similar(id: string) {
        const ids = await this.taste.similar(id);
        const songs = new Map((await this.songs.available(ids)).map((song) => [song.id, song]));

        return { songs: ids.flatMap((one) => songs.get(one) ?? []), more: false };
    }
}

/** What is chosen the most goes first, and then the ones with more songs. The cover is of the song that more people know */
function waysOf<T extends number | string>({ songs }: IMap, wordsOf: (song: IMapSong) => T[], first: T[]) {
    const tracks = new Map<T, number>();
    const best = new Map<T, IMapSong>();

    songs.forEach((song) =>
        wordsOf(song).forEach((word) => {
            addTo(tracks, word, 1);

            if (song.coverId && song.fame >= (best.get(word)?.fame ?? 0)) {
                best.set(word, song);
            }
        }),
    );

    const place = (word: T) => (first.includes(word) ? first.indexOf(word) : first.length);

    return [...tracks]
        .sort(([one, some], [other, others]) => place(one) - place(other) || others - some)
        .slice(0, WAYS)
        .map(([word, count]) => {
            const coverId = best.get(word)?.coverId;

            return { word, tracks: count, ...(coverId && { coverId }) };
        });
}
