import type { Knex } from 'knex';
import { logger } from '../lib/logger';
import { db } from './knex';

const MAX_ATTEMPTS = 4;

/**
 * Runs `work` in a transaction and runs it again if MySQL rolled it back as a deadlock victim.
 *
 * Lock order, for every transaction that moves money:
 *   1. wallets, ascending id   2. the loan   3. auto-repay settings   4. the auto-repay attempt
 * Following it is what prevents deadlocks. The retry is for the ones that index gaps can still cause.
 *
 * READ COMMITTED, because under MySQL's default the first plain read fixes a snapshot, and a read made
 * after waiting for a lock would still see the data from before the wait. The row locks do the
 * serialising; this makes sure what they protect is read fresh. It also takes fewer gap locks.
 *
 * `work` may run more than once, so it must not have effects outside the transaction.
 */
export async function withTransaction<T>(work: (trx: Knex.Transaction) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.transaction(work, { isolationLevel: 'read committed' });
    } catch (error) {
      if ((error as { code?: string }).code !== 'ER_LOCK_DEADLOCK' || attempt === MAX_ATTEMPTS) {
        throw error;
      }
      logger.warn({ attempt }, 'transaction deadlocked, retrying');
      await new Promise((resolve) => setTimeout(resolve, Math.random() * 25 * 2 ** attempt));
    }
  }
}
