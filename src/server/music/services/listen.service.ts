import { inject, injectable } from 'inversify';

import { notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';
import { IDeviceService, ISharingService, SharingTokens } from '../../sharing';
import { IVitralService, VitralTokens } from '../../vitral';

import { IListenService } from '../interfaces/music.service.interface';

@injectable()
export class ListenService implements IListenService {
    constructor(
        @inject(DatabaseTokens.IDatabase) private readonly database: IDatabase,
        @inject(VitralTokens.IVitralService) private readonly vitral: Pick<IVitralService, 'download' | 'tags'>,
        @inject(SharingTokens.ISharingService) private readonly sharing: Pick<ISharingService, 'check' | 'print'>,
        @inject(SharingTokens.IDeviceService) private readonly devices: Pick<IDeviceService, 'count'>,
    ) {}

    public async download(userId: string, id: string) {
        await this.sharing.check(id);

        const [{ tagIds, ...download }, [published], print] = await Promise.all([
            this.vitral.download(userId, id),
            this.vitral.tags(['published']),
            this.sharing.print(id),
        ]);

        // Both have to say it
        if (!tagIds.includes(published)) {
            throw notFound('Song');
        }

        return { ...download, devices: this.devices.count(id), ...(print && { print }) };
    }

    public async play(userId: string, id: string) {
        await this.sharing.check(id);
        await this.database.query(
            `insert into plays (user_id, file_id) values ($1, $2)
             on conflict (user_id, file_id, day) do update set times = plays.times + 1, last_at = now()`,
            [userId, id],
        );
    }
}
