import { inject, injectable } from 'inversify';

import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IVitralService, VitralTokens } from '../../vitral';

import { artistTag, INamed, oldArtistTag } from '../functions/track-tags.function';
import { IArtistTagService } from '../interfaces/services.interface';

const KINDS = ['album-artist', 'artist'] as const;

/**
 * The tags of the artists only had their name, and now they have their id. Vitral keeps which tag each song and each
 * folder has, and not how it is called: renaming two for each artist is enough, and nothing is hidden meanwhile
 */
@injectable()
export class ArtistTagService implements IArtistTagService {
    private settled?: Promise<void>;

    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: Pick<IVitralService, 'renameTag'>,
    ) {}

    /** Before writing or asking anything with the tag of an artist. Only the first time there is something to do */
    public settle() {
        return (this.settled ??= this.rename().catch((error) => {
            // Vitral may be down. Whoever comes next goes on
            this.settled = undefined;
            throw error;
        }));
    }

    private async rename() {
        const artists = await this.database.query<INamed>('select id, name from artists where not tagged order by id');

        for (const artist of artists) {
            for (const kind of KINDS) {
                await this.vitral.renameTag(oldArtistTag(kind, artist), artistTag(kind, artist));
            }

            await this.database.query('update artists set tagged = true where id = $1', [artist.id]);
        }
    }
}
