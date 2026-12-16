/**
 * Measures the 08:00 Auto-repay run with real worker processes, then audits every naira.
 *
 *   npm run load:auto-repay                  20,000 instalments, 2 workers
 *   npm run load:auto-repay -- --kill        also SIGKILLs a worker mid-run and starts another
 *   npm run load:auto-repay -- --count=5000 --workers=4
 *
 * Uses its own database (LOAD_DB_NAME, default lendsqrpay_load), which it DROPS and creates again.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { cpus, totalmem } from 'node:os';
import path from 'node:path';

const flag = (name: string) => process.argv.find((arg) => arg.startsWith(`--${name}`));
const option = (name: string, fallback: number) => Number(flag(name)?.split('=')[1] ?? fallback);
const COUNT = option('count', 20_000);
const WORKERS = option('workers', 2);
const KILL = Boolean(flag('kill'));
const LIMIT_SECONDS = 15 * 60;

const DATABASE = process.env.LOAD_DB_NAME ?? 'lendsqrpay_load';
if (!DATABASE.endsWith('_load')) {
  throw new Error(`Refusing to drop "${DATABASE}": the load test database must end in _load`);
}
process.env.DB_NAME = DATABASE;
process.env.LOG_LEVEL = 'warn';

const DUE = '2026-01-15';
const SLOT = new Date(`${DUE}T08:00:00+01:00`);
const LEAD_MS = 6_000;
const OWED = 10_500;
/** 70% can pay in full, 20% only in part, 10% have nothing. */
const balanceFor = (i: number) => (i % 10 < 7 ? 25_000 : i % 10 < 9 ? 4_000 : 0);

async function main(): Promise<void> {
  const { default: knex } = await import('knex');
  const { createKnexConfig, db } = await import('../src/db/knex');
  const { migrationConfig } = await import('../src/db/migrate');

  const admin = knex(createKnexConfig({ database: undefined }));
  await admin.raw('DROP DATABASE IF EXISTS ??', [DATABASE]);
  await admin.raw('CREATE DATABASE ??', [DATABASE]);
  await admin.destroy();
  await db.migrate.latest(migrationConfig);

  const disbursed = new Date('2025-12-15T09:00:00.000Z');
  const part = (number: number, dueDate: string) => ({
    number, dueDate, principal: 10_000, interest: 500, amount: OWED, amountPaid: 0, status: 'pending', paidAt: null,
  });
  const schedule = JSON.stringify([part(1, DUE), part(2, '2026-02-15')]);
  for (let start = 1; start <= COUNT; start += 1_000) {
    const ids = Array.from({ length: Math.min(1_000, COUNT - start + 1) }, (_, i) => start + i);
    const pad = (id: number) => id.toString().padStart(8, '0');
    await db('users').insert(ids.map((id) => ({ id, first_name: 'Load', last_name: `${id}`, email: `load${id}@example.ng`, phone: `080${pad(id)}`, password_hash: 'x' })));
    await db('wallets').insert(ids.map((id) => ({ id, user_id: id, account_number: `90${pad(id)}`, balance: balanceFor(id) })));
    const funded = ids.filter((id) => balanceFor(id) > 0);
    await db('ledger_entries').insert(funded.map((id) => ({ wallet_id: id, direction: 'credit', amount: balanceFor(id), category: 'funding', reference: `LOAD-${id}` })));
    await db('loans').insert(ids.map((id) => ({
      id, reference: `LN-LOAD-${id}`, user_id: id, wallet_id: id, principal: 20_000, interest_rate: 0.05, interest: 1_000,
      total_repayable: 21_000, tenure_months: 2, status: 'active', schedule, next_due_date: DUE, disbursed_at: disbursed,
    })));
    await db('auto_repay_settings').insert(ids.map((id) => ({ loan_id: id, enabled: true, next_attempt_at: SLOT })));
  }
  console.log(`seeded ${COUNT} loans due ${DUE}; starting ${WORKERS} workers at 07:59:54 Lagos`);

  const bootedAt = Date.now();
  const businessNow = () => new Date(SLOT.getTime() - LEAD_MS + (Date.now() - bootedAt));
  const start = (): ChildProcess =>
    spawn(process.execPath, ['--import', 'tsx', path.resolve(__dirname, '../src/worker.ts')], {
      env: { ...process.env, AUTO_REPAY_ENABLED: 'true', CLOCK_START: businessNow().toISOString() },
      stdio: 'inherit',
    });
  const workers = Array.from({ length: WORKERS }, start);

  const finished = async () => Number((await db('auto_repay_attempts').where({ state: 'finished' }).count<{ n: number }[]>({ n: '*' }))[0]?.n);
  let startedAt = 0;
  let killed = false;
  let done = 0;
  while (done < COUNT) {
    await new Promise((resolve) => setTimeout(resolve, 250));
    done = await finished();
    if (!startedAt && businessNow() >= SLOT) startedAt = Date.now();
    if (KILL && !killed && done > COUNT * 0.3) {
      killed = true;
      workers[0]?.kill('SIGKILL');
      workers.push(start());
      const abandoned = await db('auto_repay_attempts').where({ state: 'running' }).count({ n: '*' }).first();
      console.log(`killed worker 1 at ${done} attempts, with ${(abandoned as { n: number }).n} attempts in flight across workers`);
    }
    if (Date.now() - bootedAt > LIMIT_SECONDS * 1_000) break;
  }
  const seconds = (Date.now() - startedAt) / 1_000;
  await new Promise((resolve) => setTimeout(resolve, 2_000)); // would show an attempt that runs again
  for (const worker of workers) worker.kill('SIGTERM');

  const one = async (sql: string, bindings: unknown[] = []) => Number(Object.values((await db.raw(sql, bindings as never))[0][0])[0]);
  const expected = Array.from({ length: COUNT }, (_, i) => Math.min(balanceFor(i + 1), OWED)).reduce((a, b) => a + b, 0);
  const checks: [string, number, number][] = [
    ['attempts finished', done, COUNT],
    ['attempts in total', await one('SELECT COUNT(*) FROM auto_repay_attempts'), COUNT],
    ['notifications', await one('SELECT COUNT(*) FROM notifications'), COUNT],
    ['loans debited more than once', await one('SELECT COUNT(*) FROM (SELECT loan_id FROM repayments GROUP BY loan_id HAVING COUNT(*) > 1) t'), 0],
    ['NGN collected', await one('SELECT SUM(amount) FROM repayments'), expected],
    ['NGN allocated to instalments', await one('SELECT SUM(late_fee + interest + principal) FROM repayment_allocations'), expected],
    ['NGN added to loans.amount_paid', await one('SELECT SUM(amount_paid) FROM loans'), expected],
    ['wallets that differ from the ledger', await one(`SELECT COUNT(*) FROM (SELECT w.id FROM wallets w LEFT JOIN ledger_entries le ON le.wallet_id = w.id
      GROUP BY w.id, w.balance HAVING w.balance <> COALESCE(SUM(IF(le.direction = 'credit', le.amount, -le.amount)), 0)) t`), 0],
  ];

  console.log(`\nmachine: ${cpus()[0]?.model}, ${cpus().length} cores, ${Math.round(totalmem() / 2 ** 30)} GB; node ${process.version}`);
  console.log(`${done} attempts in ${seconds.toFixed(1)} s = ${Math.round(done / seconds)}/s with ${WORKERS} workers${KILL ? ', one killed mid-run' : ''} (limit ${LIMIT_SECONDS} s)`);
  let ok = done === COUNT && seconds < LIMIT_SECONDS;
  for (const [name, actual, wanted] of checks) {
    ok &&= actual === wanted;
    console.log(`${actual === wanted ? 'PASS' : 'FAIL'}  ${name}: ${actual}${actual === wanted ? '' : ` (expected ${wanted})`}`);
  }
  const results = await db('auto_repay_attempts').groupBy('result').select('result').count({ n: '*' }).sum({ collected: 'amount_collected' });
  console.table(results.map((row) => ({ ...row })));
  await db.destroy();
  process.exitCode = ok ? 0 : 1;
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
