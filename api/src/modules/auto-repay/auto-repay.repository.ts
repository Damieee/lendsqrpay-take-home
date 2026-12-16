import type { Knex } from 'knex';
import { db, type Executor } from '../../db/knex';
import { loadFees, type StoredFees } from '../loans/loan.position';
import type { LoanRow } from '../loans/loan.types';
import { planNextAttempt } from './auto-repay.schedule';

export type AttemptResult = 'collected' | 'partial' | 'nothing_collected' | 'failed';

export interface SettingsRow {
  loan_id: number;
  enabled: number;
  next_attempt_at: Date | null;
}

export interface AttemptRow {
  id: number;
  loan_id: number;
  scheduled_at: Date;
  state: 'running' | 'finished';
  tries: number;
  amount_attempted: number | null;
  amount_collected: number | null;
  result: AttemptResult | null;
  reason: string | null;
}

export const findSettings = (loanId: number, conn: Executor = db): Promise<SettingsRow | undefined> =>
  conn('auto_repay_settings').where({ loan_id: loanId }).first();

export const lockSettings = (loanId: number, trx: Knex.Transaction): Promise<SettingsRow | undefined> =>
  trx('auto_repay_settings').where({ loan_id: loanId }).forUpdate().first();

export async function saveSettings(
  trx: Knex.Transaction,
  loanId: number,
  values: { enabled: boolean; next_attempt_at: Date | null; updated_at: Date },
): Promise<void> {
  await trx('auto_repay_settings')
    .insert({ loan_id: loanId, ...values })
    .onConflict('loan_id')
    .merge();
}

/**
 * Moves the next attempt after a payment changed what is owed, if Auto-repay is on. An attempt that is
 * already due is left for the worker, or a payment at 08:00:00 would cancel the 08:00 attempt.
 */
export async function rescheduleAfterPayment(trx: Knex.Transaction, loanId: number, now: Date): Promise<void> {
  const settings = await lockSettings(loanId, trx);
  if (!settings?.enabled || (settings.next_attempt_at && settings.next_attempt_at <= now)) {
    return;
  }
  await scheduleNext(trx, loanId, now);
}

/** Settings must be locked and enabled. Reads the loan again, so it sees this transaction's changes. */
export async function scheduleNext(trx: Knex.Transaction, loanId: number, after: Date): Promise<Date | null> {
  const loan = (await trx<LoanRow>('loans').where({ id: loanId }).first()) as LoanRow;
  const fees = (await loadFees([loanId], trx)).get(loanId) as StoredFees;
  const next = planNextAttempt(loan, fees, after)?.at ?? null;
  await trx('auto_repay_settings').where({ loan_id: loanId }).update({ next_attempt_at: next });
  return next;
}
