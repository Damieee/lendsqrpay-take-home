import { db } from '../db/knex';
import { withTransaction } from '../db/transaction';
import { clock } from '../lib/clock';
import { forEachLimit } from '../lib/concurrency';
import { businessDate } from '../lib/dates';
import { logger } from '../lib/logger';
import { accrueFees } from '../modules/loans/loan.position';
import type { LoanRow } from '../modules/loans/loan.types';

const PAGE = 500;
const CONCURRENCY = 5;

/**
 * Brings late fees up to date as of the clock. The first run after the deploy is also the backfill:
 * it charges every missing day since each original due date, on the principal unpaid right now.
 *
 * Each loan commits on its own, so the job can be stopped and started again at any point, or run in
 * several workers at once. One loan failing does not stop the others.
 */
export async function accrueLateFees(): Promise<{ loans: number; fees: number; failed: number }> {
  const now = clock.now();
  const result = { loans: 0, fees: 0, failed: 0 };
  let cursor = 0;

  for (;;) {
    const ids: number[] = await db('loans')
      .whereIn('status', ['active', 'overdue'])
      .where('next_due_date', '<', businessDate(now))
      .where('id', '>', cursor)
      .orderBy('id')
      .limit(PAGE)
      .pluck('id');
    if (ids.length === 0) {
      break;
    }
    await forEachLimit(ids, CONCURRENCY, async (id) => {
      try {
        const added = await withTransaction(async (trx) => {
          const loan = await trx<LoanRow>('loans').where({ id }).forUpdate().first();
          return loan ? (await accrueFees(trx, loan, now)).pendingFees.length : 0;
        });
        result.fees += added;
        result.loans += added > 0 ? 1 : 0;
      } catch (error) {
        result.failed += 1;
        logger.error({ err: error, loanId: id }, 'late fee accrual failed');
      }
    });
    cursor = ids[ids.length - 1] as number;
  }

  if (result.fees > 0 || result.failed > 0) {
    logger.info(result, 'late fees accrued');
  }
  return result;
}
