import { inject, injectable } from 'inversify';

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
}
