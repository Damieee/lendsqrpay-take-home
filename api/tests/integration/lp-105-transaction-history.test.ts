import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { closeConnections, createUserWithWallet, resetDatabase } from '../helpers/factories';

const app = createApp();

describe('LP-105: transaction history stays fast for old accounts', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  async function account(entries: number) {
    const owner = await createUserWithWallet(0);
    const others = await Promise.all(Array.from({ length: 5 }, () => createUserWithWallet(0)));
    await db('ledger_entries').insert(
      Array.from({ length: entries }, (_, index) => ({
        wallet_id: owner.user.walletId,
        direction: 'credit',
        amount: 100,
        category: 'transfer_in',
        reference: `REF-${index}`,
        counterparty_wallet_id: others[index % 5]?.user.walletId,
        created_at: new Date(Date.UTC(2025, 0, 1, 0, 0, Math.floor(index / 3))), // three share each second
      })),
    );
    const page = (number: number, limit: number) =>
      request(app)
        .get('/wallet/transactions')
        .query({ page: number, limit })
        .set('Authorization', `Bearer ${owner.token}`);
    return { owner, page };
  }

  it('runs the same number of queries for 5 rows as for 100', async () => {
    const { page } = await account(100);
    const queries: string[] = [];
    const record = (query: { sql: string }) => queries.push(query.sql);
    db.on('query', record);

    await page(1, 5);
    const small = queries.splice(0).length;
    const large = await page(1, 100);
    db.removeListener('query', record);

    expect(large.body.data).toHaveLength(100);
    expect(large.body.data[0].counterparty.name).toMatch(/^Test User/);
    expect(queries.length).toBe(small);
    expect(small).toBeLessThanOrEqual(2);
  });

  it('reads one wallet through an index, without sorting', async () => {
    const { owner } = await account(300);
    const [plan] = await db.raw(
      'EXPLAIN SELECT id FROM ledger_entries WHERE wallet_id = ? ORDER BY created_at DESC, id DESC LIMIT 20',
      [owner.user.walletId],
    );

    expect(plan[0].key).toBe('idx_ledger_wallet_created');
    expect(plan[0].Extra).not.toMatch(/filesort/);
  });

  it('returns every entry exactly once across pages, newest first', async () => {
    const { page } = await account(50);
    const ids: number[] = [];
    for (let number = 1; number <= 5; number += 1) {
      const res = await page(number, 10);
      expect(res.body.meta).toEqual({ page: number, limit: 10, total: 50, pages: 5 });
      ids.push(...res.body.data.map((row: { id: number }) => row.id));
    }
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(new Set(ids).size).toBe(50);
  });
});
