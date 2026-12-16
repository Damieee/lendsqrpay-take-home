import { addMonths, businessDate, parseDateString, toDateString } from '../../lib/dates';
import { applyRate, fromKobo, roundMoney, sumMoney, toKobo } from '../../lib/money';
import type { Instalment } from './loan.types';

export interface LoanTermsInput {
  principal: number;
  tenureMonths: number;
  monthlyInterestRate: number;
  startDate: Date;
}

export interface LoanTerms {
  principal: number;
  interestRate: number;
  interest: number;
  totalRepayable: number;
  schedule: Instalment[];
}

export function buildLoanTerms({ principal, tenureMonths, monthlyInterestRate, startDate }: LoanTermsInput): LoanTerms {
  const interest = applyRate(principal, monthlyInterestRate, tenureMonths);
  const totalRepayable = roundMoney(principal + interest);

  return {
    principal,
    interestRate: monthlyInterestRate,
    interest,
    totalRepayable,
    schedule: buildRepaymentSchedule({ principal, interest, tenureMonths, startDate }),
  };
}

export function buildRepaymentSchedule({
  principal,
  interest,
  tenureMonths,
  startDate,
}: {
  principal: number;
  interest: number;
  tenureMonths: number;
  startDate: Date;
}): Instalment[] {
  // A loan paid out at 00:30 in Lagos starts that day, although it is still the day before in UTC.
  const firstDay = parseDateString(businessDate(startDate));
  const principalTotal = toKobo(principal);
  const total = principalTotal + toKobo(interest);
  const amountKobo = Math.round(total / tenureMonths);
  const principalKobo = Math.round(principalTotal / tenureMonths);

  return Array.from({ length: tenureMonths }, (_, index) => {
    // Every instalment is rounded half up; the last one takes what is left, so the sums are exact.
    const isLast = index === tenureMonths - 1;
    const due = isLast ? total - amountKobo * index : amountKobo;
    const principalDue = isLast ? principalTotal - principalKobo * index : principalKobo;
    return {
      number: index + 1,
      dueDate: toDateString(addMonths(firstDay, index + 1)),
      principal: fromKobo(principalDue),
      interest: fromKobo(due - principalDue),
      amount: fromKobo(due),
      amountPaid: 0,
      status: 'pending' as const,
      paidAt: null,
    };
  });
}

/**
 * Loans written before LP-103 was fixed have instalments that miss the loan's total by a kobo or two.
 * Puts the difference on the last instalment, the same rule new schedules follow. A no-op otherwise.
 */
export function alignSchedule(schedule: Instalment[], loan: { principal: number; interest: number; closed: boolean }): Instalment[] {
  const last = schedule.at(-1);
  if (!last) {
    return schedule;
  }
  const principalGap = roundMoney(loan.principal - sumMoney(schedule.map((item) => item.principal)));
  const interestGap = roundMoney(loan.interest - sumMoney(schedule.map((item) => item.interest)));
  if (principalGap === 0 && interestGap === 0) {
    return schedule;
  }

  const principal = roundMoney(last.principal + principalGap);
  const interest = roundMoney(last.interest + interestGap);
  const amount = roundMoney(principal + interest);
  // A closed loan was repaid in full, so its last payment did cover the difference.
  const amountPaid = loan.closed ? amount : Math.min(last.amountPaid, amount);
  const status = amountPaid >= amount ? 'paid' : amountPaid > 0 ? 'partially_paid' : 'pending';
  return [...schedule.slice(0, -1), { ...last, principal, interest, amount, amountPaid, status }];
}

/** An instalment as allocation sees it. Without fee fields it has no fees. */
type Payable = Instalment & { lateFee?: number; lateFeePaid?: number };

export interface Allocation {
  number: number;
  lateFee: number;
  interest: number;
  principal: number;
}

const unpaidFee = (item: Payable) => roundMoney((item.lateFee ?? 0) - (item.lateFeePaid ?? 0));

const isSettled = (item: Payable) => item.status === 'paid' && unpaidFee(item) <= 0;

/**
 * Settles the oldest instalment completely before the next, and within one: late fees, then interest,
 * then principal. `amountPaid` counts interest and principal only.
 */
export function allocateRepayment<T extends Payable>(
  schedule: T[],
  amount: number,
  paidAt: Date,
): { schedule: T[]; allocated: number; allocations: Allocation[] } {
  let remaining = amount;
  const allocations: Allocation[] = [];
  const take = (owed: number) => {
    const taken = Math.min(Math.max(owed, 0), remaining);
    remaining = roundMoney(remaining - taken);
    return taken;
  };

  const updated = schedule.map((item) => {
    if (remaining <= 0 || isSettled(item)) {
      return item;
    }
    const lateFee = take(unpaidFee(item));
    const interest = take(roundMoney(item.interest - item.amountPaid));
    const principal = take(roundMoney(item.amount - item.amountPaid - interest));
    allocations.push({ number: item.number, lateFee, interest, principal });

    const amountPaid = roundMoney(item.amountPaid + interest + principal);
    const fullyPaid = amountPaid >= item.amount;
    return {
      ...item,
      amountPaid,
      ...(item.lateFee === undefined ? {} : { lateFeePaid: roundMoney((item.lateFeePaid ?? 0) + lateFee) }),
      status: fullyPaid ? ('paid' as const) : amountPaid > 0 ? ('partially_paid' as const) : item.status,
      paidAt: fullyPaid ? (item.paidAt ?? paidAt.toISOString()) : item.paidAt,
    };
  });

  return { schedule: updated, allocated: roundMoney(amount - remaining), allocations };
}

export function nextDueDate(schedule: Payable[]): string | null {
  return schedule.find((item) => !isSettled(item))?.dueDate ?? null;
}
