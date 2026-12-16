import { config } from '../../config';
import { parseDateString, toDateString } from '../../lib/dates';
import { applyRate, roundMoney } from '../../lib/money';

/** Change this name whenever the rule or its rates change: every accrued fee records it. */
export const LATE_FEE_RULE = 'late-fee-v1';

const DAY_MS = 86_400_000;

export interface FeeDay {
  date: string;
  amount: number;
}

export function nextDay(date: string): string {
  return toDateString(new Date(parseDateString(date).getTime() + DAY_MS));
}

export const lateFeeCap = (instalmentAmount: number) => applyRate(instalmentAmount, config.lateFees.capRate);

/**
 * The fees an instalment still has to be charged, up to and including `today` (a Lagos date).
 * Due on day D, it is charged for D+1 onwards, half up to the kobo each day, until the total reaches
 * the cap. The day that crosses the cap is trimmed to land on it exactly.
 */
export function feesToAccrue(input: {
  dueDate: string;
  unpaidPrincipal: number;
  instalmentAmount: number;
  accrued: number;
  lastFeeDate: string | null;
  today: string;
}): FeeDay[] {
  const daily = applyRate(input.unpaidPrincipal, config.lateFees.dailyRate);
  let room = roundMoney(lateFeeCap(input.instalmentAmount) - input.accrued);
  const fees: FeeDay[] = [];
  let date = nextDay(input.lastFeeDate && input.lastFeeDate > input.dueDate ? input.lastFeeDate : input.dueDate);
  while (daily > 0 && room > 0 && date <= input.today) {
    const amount = Math.min(daily, room);
    fees.push({ date, amount });
    room = roundMoney(room - amount);
    date = nextDay(date);
  }
  return fees;
}
