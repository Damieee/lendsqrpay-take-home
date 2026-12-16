import type { Knex } from 'knex';
import { parseSchedule } from '../../modules/loans/loan.presenter';
import type { LoanRow } from '../../modules/loans/loan.types';

const BATCH = 200;

/**
 * LP-103 data repair: rewrites schedules whose instalments do not add up to the loan.
 *
 * Safe while any version of the API is serving. Each loan is locked and read again before it is
 * written, so a repayment made in between is never overwritten. Batches commit on their own, and a
 * second run finds nothing to do.
 */
export async function alignStoredSchedules(knex: Knex): Promise<number> {
  let repaired = 0;
  let cursor = 0;
  for (;;) {
    const [candidates] = (await knex.raw(
      `SELECT l.id FROM loans l
       JOIN JSON_TABLE(l.schedule, '$[*]' COLUMNS (
         principal DECIMAL(18,2) PATH '$.principal', interest DECIMAL(18,2) PATH '$.interest')) i
       WHERE l.id > ?
       GROUP BY l.id, l.principal, l.interest
       HAVING SUM(i.principal) <> l.principal OR SUM(i.interest) <> l.interest
       ORDER BY l.id LIMIT ?`,
      [cursor, BATCH],
    )) as [{ id: number }[], unknown];
    if (candidates.length === 0) {
      return repaired;
    }
    const ids = candidates.map((row) => row.id);
    await knex.transaction(async (trx) => {
      const loans = await trx<LoanRow>('loans').whereIn('id', ids).orderBy('id').forUpdate();
      for (const loan of loans) {
        await trx('loans').where({ id: loan.id }).update({ schedule: JSON.stringify(parseSchedule(loan)) });
      }
    });
    repaired += ids.length;
    cursor = ids[ids.length - 1] as number;
  }
}
