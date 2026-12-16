import request from 'supertest';
import { createApp } from '../../src/app';
import { sumMoney } from '../../src/lib/money';
import { buildLoanTerms } from '../../src/modules/loans/schedule';
import { closeConnections, resetDatabase } from '../helpers/factories';
import { createFundedUser } from '../helpers/ledger';
import { insertLoan, instalment } from '../helpers/loans';

const app = createApp();

describe('LP-103: a schedule adds up to the loan', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('holds for principal, interest and total over many amounts and tenures', () => {
    for (let tenureMonths = 1; tenureMonths <= 6; tenureMonths += 1) {
      for (let principal = 5_000; principal <= 500_000; principal += 3_333.37) {
        const amount = Math.round(principal * 100) / 100;
        const terms = buildLoanTerms({
          principal: amount,
          tenureMonths,
          monthlyInterestRate: 0.05,
          startDate: new Date('2025-03-10T09:00:00.000Z'),
        });
        expect(sumMoney(terms.schedule.map((i) => i.principal))).toBe(terms.principal);
        expect(sumMoney(terms.schedule.map((i) => i.interest))).toBe(terms.interest);
        expect(sumMoney(terms.schedule.map((i) => i.amount))).toBe(terms.totalRepayable);
      }
    }
  });

  // NGN 100,000 over 3 months, as the shipped version stored it: 3 x 38,333.33 = 114,999.99.
  const legacyLoan = async () => {
    const borrower = await createFundedUser(200_000);
    const schedule = ['2099-01-10', '2099-02-10', '2099-03-10'].map((due, i) => instalment(i + 1, due, 33_333.33, 5_000));
    const loanId = await insertLoan(borrower.user, schedule, { principal: 100_000, interest: 15_000, total_repayable: 115_000 });
    const call = (method: 'get' | 'post', path = '') =>
      request(app)[method](`/loans/${loanId}${path}`).set('Authorization', `Bearer ${borrower.token}`);
    return { call };
  };

  it('also holds for loans stored before the fix', async () => {
    const { call } = await legacyLoan();

    const { schedule, totalRepayable } = (await call('get')).body.data;

    expect(sumMoney(schedule.map((i: { amount: number }) => i.amount))).toBe(totalRepayable);
    expect(schedule.map((i: { amount: number }) => i.amount)).toEqual([38_333.33, 38_333.33, 38_333.34]);
  });

  it('closes an old loan once every instalment shown has been paid', async () => {
    const { call } = await legacyLoan();

    for (const due of (await call('get')).body.data.schedule) {
      await call('post', '/repayments').send({ amount: due.amount });
    }

    expect((await call('get')).body.data).toMatchObject({ status: 'closed', outstanding: 0 });
  });
});
