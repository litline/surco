import { SongFilter } from '../../../package';

import { IDatabase } from '../../crosscutting/database';

import { INamed } from './track-tags.function';

/**
 * The artists of a filter. With `everyName`, each one with all the others that are the same person. Nothing when one of
 * them does not exist
 */
export async function wantedArtists(
    database: IDatabase,
    { artists = [], everyName = false }: SongFilter,
): Promise<INamed[][] | undefined> {
    const wanted = [...new Set(artists)];
    const rows = await database.query<INamed & { wanted: string }>(
        `select wanted.id as wanted, artists.id, artists.name
         from artists as wanted join artists on artists.id = wanted.id or ($2 and artists.person_id = wanted.person_id)
         where wanted.id = any($1::uuid[]) order by artists.search, artists.id`,
        [wanted, everyName],
    );
    const groups = wanted.map((one) => rows.filter((row) => row.wanted === one).map(({ id, name }) => ({ id, name })));

    return groups.every((group) => group.length) ? groups : undefined;
}
