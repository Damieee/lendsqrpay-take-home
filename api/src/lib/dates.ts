import { clock } from './clock';

export const BUSINESS_TIMEZONE = 'Africa/Lagos';

export function addMonths(date: Date, months: number): Date {
  const result = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
  const targetMonth = result.getUTCMonth() + months;
  result.setUTCDate(1);
  result.setUTCMonth(targetMonth);
  const lastDay = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
  result.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return result;
}

/** The UTC day of a date-only value. For the business day of an instant, use businessDate. */
export function toDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function parseDateString(value: string): Date {
  return new Date(`${value}T00:00:00.000Z`);
}

const lagosDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** The calendar day in Lagos at an instant, as YYYY-MM-DD. Such strings compare in date order. */
export function businessDate(at: Date = clock.now()): string {
  return lagosDay.format(at);
}

/** A due date belongs to the borrower until it ends: overdue starts at 00:00 Lagos the next day. */
export function isPastDue(dueDate: string, now: Date = clock.now()): boolean {
  return dueDate < businessDate(now);
}
