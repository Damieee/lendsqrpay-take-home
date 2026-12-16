import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { closeConnections, resetDatabase, walletBalance } from '../helpers/factories';
import { createFundedUser, unbalancedWallets } from '../helpers/ledger';

vi.mock('../../src/integrations/adjutor/karma.client', () => ({
  checkKarma: vi.fn(async (identity: string) => ({
    identity,
    blacklisted: false,
    reason: null,
    checkedAt: new Date().toISOString(),
  })),
}));

const app = createApp();

describe('LP-108: a borrower has at most one open loan', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('disburses once when several applications arrive together', async () => {
    const borrower = await createFundedUser(0);
    const apply = () =>
      request(app)
        .post('/loans')
        .set('Authorization', `Bearer ${borrower.token}`)
        .send({ principal: 50_000, tenureMonths: 3 });

    const responses = await Promise.all([apply(), apply(), apply(), apply()]);

    expect(responses.map((res) => res.status).sort()).toEqual([201, 409, 409, 409]);
    expect(await db('loans').count({ n: '*' }).first()).toEqual({ n: 1 });
    expect(await walletBalance(borrower.user.walletId)).toBe(50_000);
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('is enforced by the database as well', async () => {
    const borrower = await createFundedUser(0);
    const loan = (reference: string, status: string) => ({
      reference,
      user_id: borrower.user.id,
      wallet_id: borrower.user.walletId,
      principal: 5_000,
      interest_rate: 0.05,
      interest: 250,
      total_repayable: 5_250,
      tenure_months: 1,
      status,
      schedule: '[]',
      disbursed_at: new Date(),
    });
    await db('loans').insert([loan('LN-A', 'closed'), loan('LN-B', 'closed'), loan('LN-C', 'overdue')]);

    await expect(db('loans').insert(loan('LN-D', 'active'))).rejects.toThrow(/Duplicate entry/);
  });
});
