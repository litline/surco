import { Album, AlbumDetail } from '../../../package';

/** What listeners see. Vitral says which songs are published: without it there is nothing to show, nor to play */
export interface IMusicService {
    /** The last ones first */
    albums(): Promise<Album[]>;
    album(id: string): Promise<AlbumDetail>;
    /** `hidden`: also the ones of records that are not published */
    cover(id: string, size: 'large' | 'small', hidden: boolean): Promise<Buffer>;
}
