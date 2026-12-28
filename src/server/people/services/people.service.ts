import { inject, injectable } from 'inversify';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { IPeopleService, IUser } from '../interfaces/people.service.interface';

/** Who has entered some time. The accounts live in Ory: here is only what we need to show */
@injectable()
export class PeopleService implements IPeopleService {
    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: IDatabase) {}

    public async save({ id, name, email }: IUser) {
        await this.database.query(
            `insert into users (id, name, email) values ($1, $2, $3)
             on conflict (id) do update set name = excluded.name, email = excluded.email, last_seen_at = now()`,
            [id, name, email ?? null],
        );
    }

    public async all() {
        const rows = await this.database.query<Omit<IUser, 'email'> & { email: string | null; lastSeenAt: Date }>(
            'select id, name, email, last_seen_at as "lastSeenAt" from users order by lower(name), id',
        );

        return rows.map(({ lastSeenAt, ...row }) => withoutNulls({ ...row, lastSeenAt: lastSeenAt.toISOString() }));
    }
}
