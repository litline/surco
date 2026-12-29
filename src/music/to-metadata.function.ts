import { ISongFacts } from './song-facts.interface';

const short = (text?: string) => text?.slice(0, 300);

/** What is sent with the file, for the ones that are in no record yet */
export const toMetadata = ({ title, artists = [], album, duration }: Partial<ISongFacts> = {}) => ({
    ...(title && { title: short(title) }),
    ...(artists.length && { artist: short(artists.join(', ')) }),
    ...(album && { album: short(album) }),
    ...(duration && { duration }),
});
