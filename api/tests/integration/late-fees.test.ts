import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { accrueLateFees } from '../../src/jobs/accrue-late-fees';
import { clock } from '../../src/lib/clock';
import { closeConnections, resetDatabase, walletBalance } from '../helpers/factories';
import { createFundedUser, unbalancedWallets } from '../helpers/ledger';
import { insertLoan, instalment } from '../helpers/loans';
import { legacyRepay } from '../helpers/legacy';

const app = createApp();
const at = (iso: string) => clock.freeze(new Date(iso));

async function borrowerWith(schedule: ReturnType<typeof instalment>[], overrides = {}, balance = 100_000) {
  const borrower = await createFundedUser(balance);
  const loanId = await insertLoan(borrower.user, schedule, overrides);
  const auth = ['Authorization', `Bearer ${borrower.token}`] as const;
  return {
    ...borrower,
    loanId,
    get: async () => (await request(app).get(`/loans/${loanId}`).set(...auth)).body.data,
    repay: (amount: number) => request(app).post(`/loans/${loanId}/repayments`).set(...auth).send({ amount }),
  };
}
const twoInstalments = () => [instalment(1, '2025-06-10', 10_000, 500), instalment(2, '2025-07-10', 10_000, 500)];
const feeRows = () => db('late_fee_accruals').orderBy('id');

describe('late fees', () => {
  beforeEach(resetDatabase);
  afterEach(() => clock.unfreeze());
  afterAll(closeConnections);

  it('running accrual twice on the same day does not charge twice', async () => {
    const loan = await borrowerWith(twoInstalments(), { status: 'overdue' });
    at('2025-06-13T09:00:00Z');

    await accrueLateFees();
    const first = await feeRows();
    await accrueLateFees();
    at('2025-06-13T22:59:59Z'); // still the 13th in Lagos
    await accrueLateFees();

    expect(first).toHaveLength(3);
    expect(await feeRows()).toEqual(first);
    expect((await loan.get()).schedule[0].lateFee).toBe(150);

    at('2025-06-13T23:00:00Z'); // the 14th begins
    await accrueLateFees();
    expect((await loan.get()).schedule[0].lateFee).toBe(200);
  });

  it('charges once when several workers run accrual together', async () => {
    await borrowerWith(twoInstalments(), { status: 'overdue' });
    at('2025-06-20T09:00:00Z');

    await Promise.all([accrueLateFees(), accrueLateFees(), accrueLateFees()]);

    expect(await feeRows()).toHaveLength(10);
  });

  it('backfills from the original due date on the principal unpaid now', async () => {
    // 4,500 already paid under the old rules: 500 interest, then 4,000 principal.
    const loan = await borrowerWith([instalment(1, '2025-06-10', 10_000, 500, 4_500)], { status: 'overdue' });
    at('2025-06-20T09:00:00Z');

    await accrueLateFees();

    expect((await loan.get()).schedule[0]).toMatchObject({
      lateFee: 300, lateFeePaid: 0, interestPaid: 500, principalPaid: 4_000, // 10 days x 0.5% of 6,000
    });
    expect((await loan.get()).outstanding).toBe(6_300);
  });

  it('shows the same balance before and after the job has run', async () => {
    const loan = await borrowerWith(twoInstalments(), { status: 'overdue' });
    at('2025-06-13T09:00:00Z');

    const before = await loan.get();
    await accrueLateFees();

    expect(before.outstanding).toBe(21_150);
    expect(await loan.get()).toEqual(before);
  });

  it('settles fees, interest, then principal, and records the split', async () => {
    const loan = await borrowerWith(twoInstalments(), { status: 'overdue' });
    at('2025-06-13T09:00:00Z');

    const res = await loan.repay(1_000); // 150 fees + 500 interest + 350 principal

    expect(res.body.data.loan.schedule[0]).toMatchObject({
      lateFee: 150, lateFeePaid: 150, interestPaid: 500, principalPaid: 350, amountPaid: 850, status: 'partially_paid',
    });
    expect(res.body.data.loan.outstanding).toBe(20_150);
    expect(await walletBalance(loan.user.walletId)).toBe(99_000);

    at('2025-06-14T09:00:00Z');
    await accrueLateFees(); // 0.5% of the 9,650 still unpaid
    expect((await loan.get()).schedule[0].lateFee).toBe(198.25);
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('closes the loan only when the fees are paid too', async () => {
    const loan = await borrowerWith([instalment(1, '2025-06-10', 10_000, 500)], { status: 'overdue' });
    at('2025-06-12T09:00:00Z');

    expect((await loan.repay(10_500)).body.data.loan).toMatchObject({ status: 'overdue', outstanding: 100 });
    expect((await loan.repay(100.01)).body.error.code).toBe('OVERPAYMENT');
    expect((await loan.repay(100)).body.data.loan).toMatchObject({ status: 'closed', outstanding: 0 });
  });

  it('lets finance trace a fee to the day, the base and the rule', async () => {
    const loan = await borrowerWith(twoInstalments(), { status: 'overdue' });
    at('2025-06-11T09:00:00Z');
    await accrueLateFees();

    const [row] = await feeRows();
    expect(row).toMatchObject({
      loan_id: loan.loanId, instalment_number: 1, unpaid_principal: 10_000, daily_rate: 0.005, cap: 2_100, amount: 50,
      rule: 'late-fee-v1',
    });
    expect(row.fee_date.toISOString().slice(0, 10)).toBe('2025-06-11');
  });

  describe('while the previous version is still serving', () => {
    it('shows a repayment made through the old version', async () => {
      const loan = await borrowerWith(twoInstalments(), { status: 'overdue' });
      at('2025-06-13T09:00:00Z');
      await accrueLateFees();

      await legacyRepay(loan.loanId, 1_000); // knows nothing of fees: 500 interest, 500 principal

      const view = await loan.get();
      expect(view.schedule[0]).toMatchObject({ lateFee: 150, lateFeePaid: 0, interestPaid: 500, principalPaid: 500 });
      expect(view.outstanding).toBe(20_150);
    });

    it('leaves figures that the old version reads correctly', async () => {
      const loan = await borrowerWith(twoInstalments(), { status: 'overdue' });
      at('2025-06-13T09:00:00Z');
      await loan.repay(1_000);

      const row = await db('loans').where({ id: loan.loanId }).first();
      expect(row.amount_paid).toBe(850); // principal and interest only, so its "outstanding" stays true
      expect(row.schedule.reduce((sum: number, i: { amountPaid: number }) => sum + i.amountPaid, 0)).toBe(850);

      await legacyRepay(loan.loanId, row.total_repayable - row.amount_paid); // pays off all it can see
      expect((await db('loans').where({ id: loan.loanId }).first()).status).toBe('closed');
      expect((await loan.get()).outstanding).toBe(0);
    });

    it('still collects fees left behind when the old version closes a loan', async () => {
      const loan = await borrowerWith([instalment(1, '2025-06-10', 10_000, 500)], { status: 'overdue' });
      at('2025-06-12T09:00:00Z');
      await accrueLateFees();
      await legacyRepay(loan.loanId, 10_500);

      expect(await loan.get()).toMatchObject({ status: 'overdue', outstanding: 100, nextDueDate: '2025-06-10' });
      expect((await loan.repay(100)).body.data.loan).toMatchObject({ status: 'closed', outstanding: 0 });
    });
  });
});
