import { IMap, IMapSong } from '../interfaces/map.interface';
import { pickSongs } from './pick-songs.function';
import { scorer } from './scorer.function';

const SONGS = 50;

/** What goes on after a song. Without any chance in it: it is the same for everybody */
export function similarTo(map: IMap, song: IMapSong): IMapSong[] {
    const score = scorer(map, { artists: new Map(song.artists.map((id) => [id, 1])), words: song.words }, song.id);
    const others = [...map.songs.values()].filter(({ id }) => id !== song.id);

    return pickSongs(
        others.map((other) => ({ song: other, score: score(other) })),
        { count: SONGS, perArtist: 4, perAlbum: 2 },
    ).map((one) => one.song);
}
