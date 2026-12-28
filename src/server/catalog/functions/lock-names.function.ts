import { IDatabase } from '../../crosscutting/database';

/** The names of artists and records are decided one at a time, until the transaction ends */
export async function lockNames(transaction: IDatabase) {
    await transaction.query('select pg_advisory_xact_lock($1)', [5_872_301]);
}
