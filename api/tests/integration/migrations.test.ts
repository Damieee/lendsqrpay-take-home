import path from 'node:path';
import knex, { type Knex } from 'knex';
import { createKnexConfig } from '../../src/db/knex';
import { createMigrationSource } from '../../src/db/migration-source';
import { instalment } from '../helpers/loans';

const DATABASE = `${process.env.DB_NAME}_rollout`;
const LAST_SHIPPED = '20250902101500';
const source = createMigrationSource(path.resolve(__dirname, '../../src/db/migrations'), (file) => import(file));
const upTo = (accept: (file: string) => boolean): Knex.MigratorConfig => ({
  migrationSource: { ...source, getMigrations: async () => (await source.getMigrations([])).filter(accept) },
});

async function canCreateDatabase(): Promise<boolean> {
  const admin = knex(createKnexConfig());
  try {
    await admin.raw('DROP DATABASE IF EXISTS ??', [DATABASE]);
    await admin.raw('CREATE DATABASE ??', [DATABASE]);
    return true;
  } catch {
    return false;
  } finally {
    await admin.destroy();
  }
}

/** Production as it is today, the deploy, and the previous version writing in the middle of it. */
describe('migrations on production-shaped data', () => {
  const db = knex(createKnexConfig({ database: DATABASE }));
  const loan = (id: number, userId: number, status = 'active') => ({
    id,
    reference: `LN-${id}`,
    user_id: userId,
    wallet_id: userId,
    principal: 100_000,
    interest_rate: 0.05,
    interest: 15_000,
    total_repayable: 115_000,
    tenure_months: 3,
    status,
    schedule: JSON.stringify([1, 2, 3].map((n) => instalment(n, `2099-0${n}-10`, 33_333.33, 5_000))),
    next_due_date: '2099-01-10',
    disbursed_at: new Date(),
  });
  const key = { user_id: 1, idempotency_key: 'dup-key-1', request_hash: 'h', response_status: 201, response_body: '{}' };
  const scheduleTotal = async (id: number) =>
    (await db('loans').where({ id }).first()).schedule.reduce((sum: number, i: { amount: number }) => sum + Math.round(i.amount * 100), 0);

  let allowed = false;
  beforeAll(async () => {
    allowed = await canCreateDatabase();
  });
  beforeEach(({ skip }) => skip(!allowed, 'needs a user that may create databases'));
  afterAll(async () => {
    if (allowed) await db.raw('DROP DATABASE IF EXISTS ??', [DATABASE]);
    await db.destroy();
  });

  it('expand: runs over duplicate keys, double loans and misaligned schedules', async () => {
    await db.migrate.latest(upTo((file) => file.slice(0, 14) <= LAST_SHIPPED));
    for (const id of [1, 2]) {
      await db('users').insert({ id, first_name: 'A', last_name: 'B', email: `u${id}@x.ng`, phone: `0800000000${id}`, password_hash: 'x' });
      await db('wallets').insert({ id, user_id: id, account_number: `900000000${id}` });
    }
    await db('idempotency_keys').insert([key, key]);
    await db('loans').insert([loan(1, 1), loan(2, 1)]);

    await db.migrate.latest(upTo((file) => !file.includes('_contract_')));

    expect(await scheduleTotal(1)).toBe(11_500_000);
    expect(await db('idempotency_keys').count({ n: '*' }).first()).toEqual({ n: 2 });
  });

  it('rollout: accepts the writes the previous version still makes', async () => {
    await db('idempotency_keys').insert([key, key]);
    await db('ledger_entries').insert({ wallet_id: 1, direction: 'credit', amount: 5, category: 'funding', reference: 'R1' });
    await db('repayments').insert({ reference: 'RPY-1', loan_id: 1, wallet_id: 1, amount: 5, source: 'auto_collect' });
    await db('loans').insert([loan(3, 2), loan(4, 2)]); // its LP-108 race can still happen
    expect(await scheduleTotal(3)).toBe(11_499_999);
  });

  it('contract: keeps existing double loans, repairs stragglers, and blocks new ones', async () => {
    await db.migrate.latest(upTo(() => true));

    expect(await scheduleTotal(3)).toBe(11_500_000);
    expect(await db('loans').where({ open_loan_exception: true }).orderBy('id').pluck('id')).toEqual([2, 4]);
    await expect(db('loans').insert(loan(5, 1))).rejects.toThrow(/uq_loans_one_open/);
    await db('loans').whereIn('id', [1, 2]).update({ status: 'closed' });
    await db('loans').insert(loan(5, 1));
  });
});
