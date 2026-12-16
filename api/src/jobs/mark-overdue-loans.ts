import { db } from '../db/knex';
import { businessDate } from '../lib/dates';
import { logger } from '../lib/logger';

/**
 * Brings loan status in line with the Lagos calendar, in both directions. The second update repairs
 * loans that the previous version marked overdue during their due date (LP-104).
 */
export async function markOverdueLoans(): Promise<number> {
  const today = businessDate();
  const updated = await db('loans')
    .where('status', 'active')
    .where('next_due_date', '<', today)
    .update({ status: 'overdue' });
  const restored = await db('loans')
    .where('status', 'overdue')
    .where('next_due_date', '>=', today)
    .update({ status: 'active' });

  if (updated > 0 || restored > 0) {
    logger.info({ updated, restored }, 'loan statuses brought up to date');
  }
  return updated;
}
