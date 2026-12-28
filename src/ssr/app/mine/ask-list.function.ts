import { ListDetail, SurcoApiClient } from '@package';

import { FAVORITES } from './favorites.const';

/** A list with its songs. The favourites are one more */
export async function askList(api: Pick<SurcoApiClient, 'mine'>, id: string): Promise<ListDetail> {
    return id === FAVORITES
        ? { id, name: '', updatedAt: '', ...(await api.mine.favorites()) }
        : api.mine.list(id);
}
