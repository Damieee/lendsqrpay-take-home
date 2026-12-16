import { BUSINESS_TIMEZONE } from '../../lib/dates';
import type { AttemptResult } from './auto-repay.repository';

const naira = (amount: number) => `NGN ${amount.toLocaleString('en-NG', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const when = new Intl.DateTimeFormat('en-GB', {
  timeZone: BUSINESS_TIMEZONE,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const TITLES: Record<AttemptResult, string> = {
  collected: 'Auto-repay collected your repayment',
  partial: 'Auto-repay collected part of your repayment',
  nothing_collected: 'Auto-repay did not collect anything',
  failed: 'Auto-repay could not run',
};

export function describeAttempt(
  outcome: { attempted: number; collected: number; result: AttemptResult; reason: string | null },
  loanReference: string,
  next: Date | null,
): { type: string; title: string; body: string } {
  const { attempted, collected, result, reason } = outcome;
  const what = {
    collected: `We took ${naira(collected)} from your wallet for loan ${loanReference}.`,
    partial: `We took ${naira(collected)} of the ${naira(attempted)} due on loan ${loanReference}. ${reason}.`,
    nothing_collected: `Nothing was taken for loan ${loanReference}. ${reason}.`,
    failed: `Nothing was taken for loan ${loanReference}. ${reason}.`,
  }[result];
  return {
    type: `auto_repay.${result}`,
    title: TITLES[result],
    body: next ? `${what} Next attempt: ${when.format(next)}.` : what,
  };
}
