import { inject, injectable } from 'inversify';
import { createHash, randomBytes, randomUUID } from 'node:crypto';

import { UploadKey } from '../../../package';

import { withoutNulls } from '../../catalog/functions/without-nulls.function';
import { conflict, notFound } from '../../crosscutting/common/errors/http-error';
import { DatabaseTokens, IDatabase } from '../../crosscutting/database';

import { ICurrentSession, IKeyService } from '../interfaces';

/** Whoever looks for lost secrets in a file recognises them by this */
const PREFIX = 'surco_';
const DAYS = 90;
const MOST = 10;

interface IKeyRow {
    id: string;
    name: string;
    createdAt: Date;
    usedAt: Date | null;
    expiresAt: Date;
}

const COLUMNS = 'id, name, created_at as "createdAt", used_at as "usedAt", expires_at as "expiresAt"';

const hash = (key: string) => createHash('sha256').update(key).digest('hex');
const toKey = ({ createdAt, usedAt, expiresAt, ...row }: IKeyRow): UploadKey =>
    withoutNulls({
        ...row,
        createdAt: createdAt.toISOString(),
        usedAt: usedAt?.toISOString(),
        expiresAt: expiresAt.toISOString(),
    });

/** What a program uses instead of a session. Its permissions are looked at each time, as the ones of its owner */
@injectable()
export class KeyService implements IKeyService {
    constructor(@inject(DatabaseTokens.IDatabase) private readonly database: IDatabase) {}

    public async all(userId: string) {
        const rows = await this.database.query<IKeyRow>(
            `select ${COLUMNS} from upload_keys where user_id = $1 and expires_at > now() order by created_at desc, id`,
            [userId],
        );

        return rows.map(toKey);
    }

    public async create(userId: string, name: string) {
        // The ones that are over are not worth anything
        await this.database.query('delete from upload_keys where user_id = $1 and expires_at <= now()', [userId]);

        if ((await this.all(userId)).length >= MOST) {
            throw conflict('TOO_MANY_KEYS', `There can not be more than ${MOST} keys`);
        }

        const key = PREFIX + randomBytes(32).toString('base64url');
        const [row] = await this.database.query<IKeyRow>(
            `insert into upload_keys (id, hash, user_id, name, expires_at)
             values ($1, $2, $3, $4, now() + make_interval(days => $5)) returning ${COLUMNS}`,
            [randomUUID(), hash(key), userId, name.trim(), DAYS],
        );

        return { ...toKey(row), key };
    }

    public async delete(userId: string, id: string) {
        const deleted = await this.database.query('delete from upload_keys where id = $1 and user_id = $2 returning id', [
            ...[id, userId],
        ]);

        if (!deleted.length) {
            throw notFound('Key');
        }
    }

    public async get(key: string): Promise<ICurrentSession | undefined> {
        if (!key.startsWith(PREFIX)) {
            return undefined;
        }

        const [row] = await this.database.query<{ id: string; userId: string; name: string; email: string | null }>(
            `update upload_keys set used_at = now() from users
             where hash = $1 and expires_at > now() and users.id = user_id
             returning upload_keys.id, user_id as "userId", users.name, email`,
            [hash(key)],
        );

        return (
            row && {
                id: row.id,
                user: { id: row.userId, name: row.name, email: row.email ?? undefined },
                onlyDrafts: true,
            }
        );
    }
}
