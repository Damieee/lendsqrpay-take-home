import { businessDate } from '../../lib/dates';
import { nextDay } from '../late-fees/late-fee.rules';
import { buildPosition, dueBy, instalmentOutstanding, type StoredFees } from '../loans/loan.position';
import type { LoanRow } from '../loans/loan.types';

const DAILY_SLOT = '08:00';
const DUE_DATE_SLOTS = [DAILY_SLOT, '14:00', '20:00'];

export interface PlannedAttempt {
  at: Date;
  amount: number;
}

/** Lagos is UTC+1 all year; Nigeria has no daylight saving. */
const lagosInstant = (date: string, time: string) => new Date(`${date}T${time}:00+01:00`);

/**
 * The first slot after an instant for an instalment: 08:00, 14:00 and 20:00 on its due date, then 08:00
 * every day after it. Slots missed while the workers were down are not repeated one by one.
 */
export function nextSlot(dueDate: string, after: Date): Date {
  const onDueDate = DUE_DATE_SLOTS.map((time) => lagosInstant(dueDate, time)).find((slot) => slot > after);
  if (onDueDate) {
    return onDueDate;
  }
  const today = businessDate(after);
  const morning = lagosInstant(today, DAILY_SLOT);
  return today > dueDate && morning > after ? morning : lagosInstant(nextDay(today), DAILY_SLOT);
}

/**
 * When the next attempt on a loan runs, and what it will ask for. One attempt covers everything due by
 * then: arrears first, then the instalment due that day. The amount includes the late fees that will
 * have been added by that morning.
 */
export function planNextAttempt(loan: LoanRow, fees: StoredFees, after: Date): PlannedAttempt | null {
  const unsettled = buildPosition(loan, fees, after).instalments.filter((item) => instalmentOutstanding(item) > 0);
  const [at] = unsettled.map((item) => nextSlot(item.dueDate, after)).sort((a, b) => a.getTime() - b.getTime());
  return at ? { at, amount: amountDueAt(loan, fees, at) } : null;
}

export function amountDueAt(loan: LoanRow, fees: StoredFees, at: Date): number {
  return dueBy(buildPosition(loan, fees, at).instalments, businessDate(at));
}
