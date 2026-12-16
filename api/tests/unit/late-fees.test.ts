import { feesToAccrue } from '../../src/modules/late-fees/late-fee.rules';
import { allocateRepayment } from '../../src/modules/loans/schedule';
import { instalment } from '../helpers/loans';

const base = { dueDate: '2025-06-10', unpaidPrincipal: 10_000, instalmentAmount: 10_500, accrued: 0, lastFeeDate: null };
const total = (fees: { amount: number }[]) => Math.round(fees.reduce((sum, fee) => sum + fee.amount * 100, 0)) / 100;

describe('late fee rule', () => {
  it('charges nothing on the due date and one day from the start of the next', () => {
    expect(feesToAccrue({ ...base, today: '2025-06-10' })).toEqual([]);
    expect(feesToAccrue({ ...base, today: '2025-06-11' })).toEqual([{ date: '2025-06-11', amount: 50 }]);
  });

  it('fills in every missing day, across months, and only the missing ones', () => {
    const all = feesToAccrue({ ...base, dueDate: '2025-02-26', today: '2025-03-02' });
    expect(all.map((fee) => fee.date)).toEqual(['2025-02-27', '2025-02-28', '2025-03-01', '2025-03-02']);

    const rest = feesToAccrue({ ...base, dueDate: '2025-02-26', today: '2025-03-02', accrued: 100, lastFeeDate: '2025-02-28' });
    expect(rest.map((fee) => fee.date)).toEqual(['2025-03-01', '2025-03-02']);
  });

  it('rounds each day half up to the kobo', () => {
    expect(feesToAccrue({ ...base, unpaidPrincipal: 33_333.33, today: '2025-06-12' }).map((f) => f.amount)).toEqual([166.67, 166.67]);
    expect(feesToAccrue({ ...base, unpaidPrincipal: 101, today: '2025-06-11' })[0]?.amount).toBe(0.51); // 0.505
  });

  it('stops exactly at 20% of the instalment amount, trimming the last day', () => {
    // 6,900.00 principal costs 34.50 a day; the cap of 1,600.00 falls inside day 47.
    const fees = feesToAccrue({ ...base, unpaidPrincipal: 6_900, instalmentAmount: 8_000, today: '2026-06-10' });
    expect(fees).toHaveLength(47);
    expect(fees.at(-1)?.amount).toBe(13);
    expect(total(fees)).toBe(1_600);
  });

  it('charges nothing once the principal is paid', () => {
    expect(feesToAccrue({ ...base, unpaidPrincipal: 0, today: '2025-07-10' })).toEqual([]);
  });
});

describe('allocation with late fees', () => {
  const paidAt = new Date('2025-06-15T10:00:00.000Z');
  const schedule = () => [
    { ...instalment(1, '2025-05-10', 10_000, 500), lateFee: 300, lateFeePaid: 100 },
    { ...instalment(2, '2025-06-10', 10_000, 500), lateFee: 250, lateFeePaid: 0 },
  ];

  it.each([
    [150, [{ number: 1, lateFee: 150, interest: 0, principal: 0 }]],
    [600, [{ number: 1, lateFee: 200, interest: 400, principal: 0 }]],
    [1_700, [{ number: 1, lateFee: 200, interest: 500, principal: 1_000 }]],
    [11_000, [
      { number: 1, lateFee: 200, interest: 500, principal: 10_000 },
      { number: 2, lateFee: 250, interest: 50, principal: 0 },
    ]],
  ])('splits %d into fees, interest, then principal, oldest instalment first', (amount, expected) => {
    const result = allocateRepayment(schedule(), amount, paidAt);
    expect(result.allocations).toEqual(expected);
    expect(result.allocated).toBe(amount);
  });
});
