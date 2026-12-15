import { db } from '../db/knex';
import { logger } from '../lib/logger';

export async function markOverdueLoans(): Promise<number> {
  const updated = await db('loans')
    .where('status', 'active')
    .whereNotNull('next_due_date')
    .whereRaw('next_due_date < NOW()')
    .update({ status: 'overdue' });

  if (updated > 0) {
    logger.info({ updated }, 'loans marked overdue');
  }
  return updated;
}
