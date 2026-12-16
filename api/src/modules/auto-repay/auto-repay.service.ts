import { db } from '../../db/knex';
import { withTransaction } from '../../db/transaction';
import { clock } from '../../lib/clock';
import { BusinessRuleError, NotFoundError } from '../../lib/errors';
import type { AuthenticatedUser } from '../auth/auth.types';
import { loadFees, type StoredFees } from '../loans/loan.position';
import type { LoanRow } from '../loans/loan.types';
import { findSettings, lockSettings, saveSettings, type AttemptRow } from './auto-repay.repository';
import { amountDueAt, planNextAttempt, type PlannedAttempt } from './auto-repay.schedule';

const ownedLoan = async (user: AuthenticatedUser, loanId: number): Promise<LoanRow> => {
  const loan = await db<LoanRow>('loans').where({ id: loanId, user_id: user.id }).first();
  if (!loan) {
    throw new NotFoundError('Loan');
  }
  return loan;
};

const present = (planned: PlannedAttempt | null) => planned && { at: planned.at.toISOString(), amount: planned.amount };

/** An attempt that is due but not yet picked up asks for what is owed now, not what was owed at its slot. */
const scheduled = (loan: LoanRow, fees: StoredFees, at: Date, now: Date): PlannedAttempt => ({
  at,
  amount: amountDueAt(loan, fees, at > now ? at : now),
});

export async function setAutoRepay(user: AuthenticatedUser, loanId: number, enabled: boolean) {
  await ownedLoan(user, loanId);
  return withTransaction(async (trx) => {
    const now = clock.now();
    // Waits for a payment or attempt in progress, so the plan is made from settled figures.
    const loan = (await trx<LoanRow>('loans').where({ id: loanId }).forUpdate().first()) as LoanRow;
    const settings = await lockSettings(loanId, trx);

    if (!enabled) {
      // Only the schedule is cleared. An attempt that has started has its own row and carries on.
      await saveSettings(trx, loanId, { enabled: false, next_attempt_at: null, updated_at: now });
      return { enabled: false, nextAttempt: null };
    }

    const fees = (await loadFees([loanId], trx)).get(loanId) as StoredFees;
    if (settings?.enabled && settings.next_attempt_at) {
      return { enabled: true, nextAttempt: present(scheduled(loan, fees, settings.next_attempt_at, now)) };
    }
    const planned = planNextAttempt(loan, fees, now);
    if (!planned) {
      throw new BusinessRuleError('LOAN_CLOSED', 'This loan is already fully repaid');
    }
    await saveSettings(trx, loanId, { enabled: true, next_attempt_at: planned.at, updated_at: now });
    return { enabled: true, nextAttempt: present(planned) };
  });
}

/** For the dashboard. `ifEnabled` is what the confirmation shows before anything is switched on. */
export async function getAutoRepay(user: AuthenticatedUser, loanId: number) {
  const loan = await ownedLoan(user, loanId);
  const now = clock.now();
  const [settings, feesByLoan, running] = await Promise.all([
    findSettings(loanId),
    loadFees([loanId]),
    db('auto_repay_attempts').where({ loan_id: loanId, state: 'running' }).first('id'),
  ]);
  const fees = feesByLoan.get(loanId) as StoredFees;
  const enabled = Boolean(settings?.enabled);
  const next = settings?.next_attempt_at ?? null;
  return {
    enabled,
    nextAttempt: enabled && next ? present(scheduled(loan, fees, next, now)) : null,
    ifEnabled: enabled ? null : present(planNextAttempt(loan, fees, now)),
    inProgress: Boolean(running) || (enabled && next !== null && next <= now),
  };
}

/** Finished attempts only: one that is still running has no result yet. */
export async function listAttempts(user: AuthenticatedUser, loanId: number) {
  await ownedLoan(user, loanId);
  const rows: AttemptRow[] = await db('auto_repay_attempts')
    .where({ loan_id: loanId, state: 'finished' })
    .orderBy([
      { column: 'scheduled_at', order: 'desc' },
      { column: 'id', order: 'desc' },
    ]);
  return rows.map((row) => ({
    id: row.id,
    scheduledAt: row.scheduled_at.toISOString(),
    amountAttempted: row.amount_attempted,
    amountCollected: row.amount_collected,
    result: row.result,
    reason: row.reason,
  }));
}
