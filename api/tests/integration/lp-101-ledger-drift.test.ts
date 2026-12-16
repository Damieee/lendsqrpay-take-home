import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import * as ledger from '../../src/modules/wallets/ledger.repository';
import { closeConnections, resetDatabase, walletBalance } from '../helpers/factories';
import { createFundedUser, runOpsQuery, unbalancedWallets } from '../helpers/ledger';

const app = createApp();
let key = 0;

const transfer = (token: string, accountNumber: string, amount: number, narration?: string) =>
  request(app)
    .post('/wallet/transfers')
    .set('Authorization', `Bearer ${token}`)
    .set('Idempotency-Key', `lp-101-test-${(key += 1)}`)
    .send({ accountNumber, amount, narration });

describe('LP-101: wallet balances always equal the ledger', () => {
  beforeEach(resetDatabase);
  afterEach(() => vi.restoreAllMocks());
  afterAll(closeConnections);

  it('does not keep the receiver credit when the transfer rolls back', async () => {
    const sender = await createFundedUser(20_000);
    const receiver = await createFundedUser(0);
    vi.spyOn(ledger, 'insertLedgerEntries').mockRejectedValueOnce(new Error('connection lost'));

    const res = await transfer(sender.token, receiver.accountNumber, 5_000);

    expect(res.status).toBe(500);
    expect(await walletBalance(receiver.user.walletId)).toBe(0);
    expect(await walletBalance(sender.user.walletId)).toBe(20_000);
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('accepts the 200 character note the API allows', async () => {
    const sender = await createFundedUser(20_000);
    const receiver = await createFundedUser(0);

    const res = await transfer(sender.token, receiver.accountNumber, 5_000, 'x'.repeat(200));

    expect(res.status).toBe(201);
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('rounds the fee half up to the kobo, and debits exactly what the ledger records', async () => {
    const sender = await createFundedUser(20_000);
    const receiver = await createFundedUser(0);

    const res = await transfer(sender.token, receiver.accountNumber, 2_001); // 0.5% = 10.005

    expect(res.body.data.fee).toBe(10.01);
    expect(res.body.data.totalDebited).toBe(2_011.01);
    expect(await walletBalance(sender.user.walletId)).toBe(17_988.99);
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('settles simultaneous transfers in opposite directions', async () => {
    const a = await createFundedUser(50_000);
    const b = await createFundedUser(50_000);

    const results = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        index % 2 === 0 ? transfer(a.token, b.accountNumber, 1_000) : transfer(b.token, a.accountNumber, 1_000),
      ),
    );

    expect(results.map((res) => res.status)).toEqual(Array(10).fill(201));
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('gives Finance every affected wallet and the exact amount', async () => {
    const healthy = await createFundedUser(1_000);
    const drifted = await createFundedUser(4_000);
    const neverUsed = await createFundedUser(0);
    await db('wallets').where({ id: drifted.user.walletId }).increment('balance', 2_500);
    await db('wallets').where({ id: neverUsed.user.walletId }).increment('balance', 0.01);

    const rows = await runOpsQuery<{ wallet_id: number; off_by: number }>('lp-101-find-drift.sql');

    expect(rows.map((row) => [row.wallet_id, row.off_by])).toEqual([
      [drifted.user.walletId, 2_500],
      [neverUsed.user.walletId, 0.01],
    ]);
    expect(rows.map((row) => row.wallet_id)).not.toContain(healthy.user.walletId);
  });
});
