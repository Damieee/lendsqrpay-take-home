import { isPastDue } from '../../lib/dates';
import { sumMoney } from '../../lib/money';
import type { Instalment, LoanRow } from './loan.types';
import { buildPosition, instalmentOutstanding, outstandingOn, type StoredFees } from './loan.position';
import { alignSchedule, nextDueDate } from './schedule';
import { clock } from '../../lib/clock';

type StoredSchedule = Pick<LoanRow, 'schedule' | 'principal' | 'interest' | 'status'>;

/** The only way to read `loans.schedule`: instalments always add up to the loan. */
export function parseSchedule(loan: StoredSchedule): Instalment[] {
  const stored = typeof loan.schedule === 'string' ? (JSON.parse(loan.schedule) as Instalment[]) : loan.schedule;
  return alignSchedule(stored, { principal: loan.principal, interest: loan.interest, closed: loan.status === 'closed' });
}

const NO_FEES: StoredFees = new Map();

/** Everything a borrower sees is worked out as of `now`, including today's fee if no job has stored it yet. */
export function presentLoanSummary(loan: LoanRow, now: Date = clock.now(), fees: StoredFees = NO_FEES) {
  const { instalments } = buildPosition(loan, fees, now);
  const outstanding = outstandingOn(instalments);
  // The previous version can close a loan without seeing its late fees. Those are still owed.
  const closedWithFees = loan.status === 'closed' && outstanding > 0;
  return {
    id: loan.id,
    reference: loan.reference,
    principal: loan.principal,
    totalRepayable: loan.total_repayable,
    amountPaid: loan.amount_paid,
    outstanding,
    lateFees: sumMoney(instalments.map((item) => item.lateFee)),
    lateFeesPaid: sumMoney(instalments.map((item) => item.lateFeePaid)),
    tenureMonths: loan.tenure_months,
    status: closedWithFees ? ('overdue' as const) : loan.status,
    nextDueDate: outstanding > 0 ? nextDueDate(instalments) : null,
    disbursedAt: loan.disbursed_at,
  };
}

export function presentLoanDetail(loan: LoanRow, now: Date = clock.now(), fees: StoredFees = NO_FEES) {
  const { instalments } = buildPosition(loan, fees, now);
  return {
    ...presentLoanSummary(loan, now, fees),
    interestRate: loan.interest_rate,
    interest: loan.interest,
    closedAt: loan.closed_at,
    schedule: instalments.map((instalment) => {
      const owed = instalmentOutstanding(instalment);
      return {
        ...instalment,
        status: owed > 0 && instalment.status === 'paid' ? ('partially_paid' as const) : instalment.status,
        overdue: owed > 0 && isPastDue(instalment.dueDate, now),
      };
    }),
  };
}
