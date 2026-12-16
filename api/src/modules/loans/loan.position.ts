import type { Knex } from 'knex';
import { db, type Executor } from '../../db/knex';
import { businessDate, toDateString } from '../../lib/dates';
import { roundMoney, sumMoney } from '../../lib/money';
import { feesToAccrue, LATE_FEE_RULE, lateFeeCap, type FeeDay } from '../late-fees/late-fee.rules';
import { config } from '../../config';
import { parseSchedule } from './loan.presenter';
import type { Instalment, LoanRow } from './loan.types';

/**
 * What a borrower owes, instalment by instalment.
 *
 * `loans.schedule` is the only record of principal and interest paid, because the previous version
 * reads and writes it too. `amountPaid` there excludes fees, and covers interest before principal, so
 * both shares follow from it and never need storing. Fees live in their own tables.
 */
export interface InstalmentPosition extends Instalment {
  interestPaid: number;
  principalPaid: number;
  lateFee: number;
  lateFeePaid: number;
}

/** Fee totals per instalment number, as stored. */
export type StoredFees = Map<number, { accrued: number; paid: number; lastFeeDate: string | null }>;

interface PendingFee extends FeeDay {
  instalmentNumber: number;
  unpaidPrincipal: number;
  cap: number;
}

export interface LoanPosition {
  instalments: InstalmentPosition[];
  /** Fees due by now that are not stored yet. Already included in `instalments`. */
  pendingFees: PendingFee[];
}

export function buildPosition(loan: LoanRow, fees: StoredFees, at: Date): LoanPosition {
  const today = businessDate(at);
  const pendingFees: PendingFee[] = [];
  const instalments = parseSchedule(loan).map((item): InstalmentPosition => {
    const stored = fees.get(item.number) ?? { accrued: 0, paid: 0, lastFeeDate: null };
    const interestPaid = Math.min(item.amountPaid, item.interest);
    const principalPaid = roundMoney(item.amountPaid - interestPaid);
    const unpaidPrincipal = roundMoney(item.principal - principalPaid);
    const missing = feesToAccrue({
      dueDate: item.dueDate,
      unpaidPrincipal,
      instalmentAmount: item.amount,
      accrued: stored.accrued,
      lastFeeDate: stored.lastFeeDate,
      today,
    });
    const cap = lateFeeCap(item.amount);
    pendingFees.push(...missing.map((fee) => ({ ...fee, instalmentNumber: item.number, unpaidPrincipal, cap })));
    return {
      ...item,
      interestPaid,
      principalPaid,
      lateFee: sumMoney([stored.accrued, ...missing.map((fee) => fee.amount)]),
      lateFeePaid: stored.paid,
    };
  });
  return { instalments, pendingFees };
}

export const instalmentOutstanding = (item: InstalmentPosition) =>
  roundMoney(item.amount - item.amountPaid + item.lateFee - item.lateFeePaid);

export const outstandingOn = (instalments: InstalmentPosition[]) => sumMoney(instalments.map(instalmentOutstanding));

/** Owed on every instalment due on or before a Lagos date. */
export const dueBy = (instalments: InstalmentPosition[], date: string) =>
  outstandingOn(instalments.filter((item) => item.dueDate <= date));

export async function loadFees(loanIds: number[], conn: Executor = db): Promise<Map<number, StoredFees>> {
  const byLoan = new Map<number, StoredFees>(loanIds.map((id) => [id, new Map()]));
  if (loanIds.length === 0) {
    return byLoan;
  }
  const entry = (loanId: number, number: number) => {
    const fees = byLoan.get(loanId) as StoredFees;
    const current = fees.get(number) ?? { accrued: 0, paid: 0, lastFeeDate: null };
    fees.set(number, current);
    return current;
  };
  const accrued: { loan_id: number; instalment_number: number; total: number; last_date: Date }[] = await conn(
    'late_fee_accruals',
  )
    .whereIn('loan_id', loanIds)
    .groupBy('loan_id', 'instalment_number')
    .select('loan_id', 'instalment_number')
    .sum({ total: 'amount' })
    .max({ last_date: 'fee_date' });
  for (const row of accrued) {
    Object.assign(entry(row.loan_id, row.instalment_number), {
      accrued: row.total,
      lastFeeDate: toDateString(row.last_date),
    });
  }
  const paid: { loan_id: number; instalment_number: number; total: number }[] = await conn('repayment_allocations')
    .whereIn('loan_id', loanIds)
    .groupBy('loan_id', 'instalment_number')
    .select('loan_id', 'instalment_number')
    .sum({ total: 'late_fee' });
  for (const row of paid) {
    entry(row.loan_id, row.instalment_number).paid = row.total;
  }
  return byLoan;
}

/**
 * Stores every fee due by `at` and returns the resulting position. The loan must be locked by `trx`.
 * Anything that takes money calls this first, so a payment never depends on when the job last ran.
 */
export async function accrueFees(trx: Knex.Transaction, loan: LoanRow, at: Date): Promise<LoanPosition> {
  const fees = (await loadFees([loan.id], trx)).get(loan.id) as StoredFees;
  const position = buildPosition(loan, fees, at);
  if (position.pendingFees.length > 0) {
    await trx('late_fee_accruals').insert(
      position.pendingFees.map((fee) => ({
        loan_id: loan.id,
        instalment_number: fee.instalmentNumber,
        fee_date: fee.date,
        unpaid_principal: fee.unpaidPrincipal,
        daily_rate: config.lateFees.dailyRate,
        cap: fee.cap,
        amount: fee.amount,
        rule: LATE_FEE_RULE,
        created_at: at,
      })),
    );
  }
  return position;
}
