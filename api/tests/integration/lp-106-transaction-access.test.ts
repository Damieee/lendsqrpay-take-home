import request from 'supertest';
import { createApp } from '../../src/app';
import { closeConnections, resetDatabase } from '../helpers/factories';
import { createFundedUser } from '../helpers/ledger';

const app = createApp();

const history = (token: string, query: Record<string, string | number>) =>
  request(app).get('/wallet/transactions').query(query).set('Authorization', `Bearer ${token}`);

describe('LP-106: transaction history is private to its owner', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('refuses another wallet, and does not reveal whether it exists', async () => {
    const attacker = await createFundedUser(100);
    const victim = await createFundedUser(9_999);

    const existing = await history(attacker.token, { walletId: victim.user.walletId });
    const missing = await history(attacker.token, { walletId: 999_999 });

    expect(existing.status).toBe(403);
    expect(existing.body.data).toBeUndefined();
    expect(missing.status).toBe(existing.status);
    expect(missing.body.error.code).toBe(existing.body.error.code);
  });

  it('does not run SQL sent in the sort parameter', async () => {
    const attacker = await createFundedUser(100);

    const res = await history(attacker.token, { sort: ',(select sleep(1))' });

    expect(res.status).toBe(422);
  });

  it('keeps working for the mobile app and for the current dashboard', async () => {
    const owner = await createFundedUser(100);

    const mobile = await history(owner.token, { page: 1, limit: 20 });
    const dashboard = await history(owner.token, { walletId: owner.user.walletId, page: 1, limit: 10, sort: 'desc' });
    const upperCase = await history(owner.token, { sort: 'ASC' });

    expect(mobile.body.meta).toEqual({ page: 1, limit: 20, total: 1, pages: 1 });
    expect(mobile.body.data).toHaveLength(1);
    expect(dashboard.status).toBe(200);
    expect(upperCase.status).toBe(200);
  });
});
