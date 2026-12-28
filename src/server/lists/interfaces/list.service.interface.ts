import { List, ListCreate, ListDetail, ListUpdate, Mine, Songs } from '../../../package';

/** What each person has. Nobody else can see it: for the others, it does not exist */
export interface IListService {
    /** Everything at a glance, for the hearts and the menus */
    mine(userId: string): Promise<Mine>;
    /** The last ones first */
    favorites(userId: string): Promise<Songs>;
    setFavorite(userId: string, songId: string, favorite: boolean): Promise<void>;
    one(userId: string, id: string): Promise<ListDetail>;
    create(userId: string, list: ListCreate): Promise<List>;
    update(userId: string, id: string, changes: ListUpdate): Promise<List>;
    delete(userId: string, id: string): Promise<void>;
    /** At the end, without the ones it already has. Says how many are new */
    add(userId: string, id: string, songIds: string[]): Promise<{ added: number }>;
    remove(userId: string, id: string, songId: string): Promise<void>;
    /** The ones that are not said go after */
    sort(userId: string, id: string, songIds: string[]): Promise<void>;
}
