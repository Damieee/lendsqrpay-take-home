import { db } from '../../src/db/knex';
import type { Instalment } from '../../src/modules/loans/loan.types';

let counter = 0;

export const instalment = (number: number, dueDate: string, principal: number, interest: number, amountPaid = 0): Instalment => {
  const amount = Math.round((principal + interest) * 100) / 100;
  return {
    number,
    dueDate,
    principal,
    interest,
    amount,
    amountPaid,
    status: amountPaid >= amount ? 'paid' : amountPaid > 0 ? 'partially_paid' : 'pending',
    paidAt: null,
  };
};

/** Inserts a loan exactly as the shipped version would have written it. */
export async function insertLoan(
  user: { id: number; walletId: number },
  schedule: Instalment[],
  overrides: Record<string, unknown> = {},
): Promise<number> {
  const sum = (pick: (item: Instalment) => number) => Math.round(schedule.reduce((t, i) => t + pick(i), 0) * 100) / 100;
  counter += 1;
  const [id] = await db('loans').insert({
    reference: `LN-TEST-${counter}`,
    user_id: user.id,
    wallet_id: user.walletId,
    principal: sum((i) => i.principal),
    interest_rate: 0.05,
    interest: sum((i) => i.interest),
    total_repayable: sum((i) => i.amount),
    amount_paid: sum((i) => i.amountPaid),
    tenure_months: schedule.length,
    status: 'active',
    schedule: JSON.stringify(schedule),
    next_due_date: schedule.find((i) => i.status !== 'paid')?.dueDate ?? null,
    disbursed_at: new Date('2025-01-01T09:00:00.000Z'),
    ...overrides,
  });
  return Number(id);
}
