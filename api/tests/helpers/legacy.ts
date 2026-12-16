import { db } from '../../src/db/knex';
import { clock } from '../../src/lib/clock';
import type { Instalment } from '../../src/modules/loans/loan.types';

const round = (value: number) => Math.round(value * 100) / 100;

/**
 * What a repayment does to the database in version 1.14.2 (commit dae7c0d): allocateRepayment and
 * settleLoan, copied rather than imported so that they cannot change along with this codebase.
 */
export async function legacyRepay(loanId: number, amount: number): Promise<void> {
  await db.transaction(async (trx) => {
    const loan = await trx('loans').where({ id: loanId }).forUpdate().first();
    const paidAt = clock.now();
    let remaining = amount;
    const schedule = (loan.schedule as Instalment[]).map((item) => {
      if (remaining <= 0 || item.status === 'paid') return item;
      const applied = Math.min(round(item.amount - item.amountPaid), remaining);
      remaining = round(remaining - applied);
      const amountPaid = round(item.amountPaid + applied);
      const full = amountPaid >= item.amount;
      return { ...item, amountPaid, status: full ? 'paid' : 'partially_paid', paidAt: full ? paidAt.toISOString() : item.paidAt };
    });
    const amountPaid = round(loan.amount_paid + amount);
    const closed = amountPaid >= loan.total_repayable;
    const upcoming = schedule.find((item) => item.status !== 'paid')?.dueDate ?? null;
    const reference = `RPY-OLD-${loanId}-${amountPaid}`;
    await trx('wallets').where({ id: loan.wallet_id }).decrement('balance', amount);
    await trx('ledger_entries').insert({ wallet_id: loan.wallet_id, direction: 'debit', amount, category: 'loan_repayment', reference });
    await trx('repayments').insert({ reference, loan_id: loanId, wallet_id: loan.wallet_id, amount, source: 'manual' });
    await trx('loans').where({ id: loanId }).update({
      schedule: JSON.stringify(schedule),
      amount_paid: amountPaid,
      next_due_date: closed ? null : upcoming,
      status: closed ? 'closed' : loan.status,
      closed_at: closed ? paidAt : null,
    });
  });
}
