import { IDatabase } from '../../crosscutting/database';

export type Action = 'changed' | 'created' | 'published' | 'restored' | 'trashed' | 'withdrawn';

/** Who did what. The subject is written as it was called then */
export async function writeActivity(database: IDatabase, userId: string, action: Action, subject: string) {
    await database.query('insert into activity (user_id, action, subject) values ($1, $2, $3)', [
        userId,
        action,
        subject,
    ]);
}
