import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { closeConnections, resetDatabase } from '../helpers/factories';
import { createFundedUser, unbalancedWallets } from '../helpers/ledger';
import { insertLoan, instalment } from '../helpers/loans';

const app = createApp();

const fund = (accountNumber: string, reference: string, amount: number) =>
  request(app)
    .post('/webhooks/funding')
    .send({
      event: 'collection.successful',
      data: { reference, accountNumber, amount, currency: 'NGN', paidAt: '2025-06-01T07:00:00.000Z' },
    });

describe('LP-110: repayments survive the 08:00 salary credits', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('never answers 500 when a salary lands during a manual repayment', async () => {
    const statuses: number[] = [];
    for (let round = 0; round < 48; round += 1) {
      const borrower = await createFundedUser(50_000);
      const loanId = await insertLoan(
        borrower.user,
        [instalment(1, '2025-02-01', 20_000, 1_000), instalment(2, '2099-01-01', 20_000, 1_000)],
        { status: 'overdue' },
      );
      // Sweep the gap between the two, so some rounds meet with each holding one lock.
      const repay = async () => {
        await new Promise((resolve) => setTimeout(resolve, round % 12));
        return request(app)
          .post(`/loans/${loanId}/repayments`)
          .set('Authorization', `Bearer ${borrower.token}`)
          .send({ amount: 1_000 });
      };
      const [repayment, funding] = await Promise.all([
        repay(),
        fund(borrower.accountNumber, `SALARY-${round}`, 10_000),
      ]);
      statuses.push(repayment.status, funding.status);
    }

    expect(statuses.filter((status) => status >= 500)).toEqual([]);
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('credits every one of several payments landing on the same wallet together', async () => {
    const borrower = await createFundedUser(0);

    const responses = await Promise.all(
      Array.from({ length: 12 }, (_, index) => fund(borrower.accountNumber, `BONUS-${index}`, 1_000)),
    );

    expect(responses.map((res) => res.status)).toEqual(Array(12).fill(200));
    expect(await db('wallets').where({ id: borrower.user.walletId }).first('balance')).toEqual({ balance: 12_000 });
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('retries a transaction that the database picked as a deadlock victim', async () => {
    const { withTransaction } = await import('../../src/db/transaction');
    let attempts = 0;
    const result = await withTransaction(async () => {
      attempts += 1;
      if (attempts < 3) {
        throw Object.assign(new Error('Deadlock found when trying to get lock'), { code: 'ER_LOCK_DEADLOCK' });
      }
      return 'done';
    });
    expect([result, attempts]).toEqual(['done', 3]);
  });
});
