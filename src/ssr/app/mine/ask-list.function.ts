import { ListDetail, SurcoApiClient } from '@package';

import { FAVORITES } from './favorites.const';
import { isHabit } from './habits.const';

/** A list with its songs. The favourites, and what comes from what this person listens to, are some more */
export async function askList(api: Pick<SurcoApiClient, 'mine'>, id: string): Promise<ListDetail> {
    if (id !== FAVORITES && !isHabit(id)) {
        return api.mine.list(id);
    }

    return { id, name: '', updatedAt: '', ...(await (isHabit(id) ? api.mine.habit(id) : api.mine.favorites())) };
}
