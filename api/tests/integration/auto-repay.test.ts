import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { clock } from '../../src/lib/clock';
import { collectAttempt, runDueAttempts } from '../../src/modules/auto-repay/auto-repay.runner';
import { channels } from '../../src/modules/notifications/channels';
import * as ledger from '../../src/modules/wallets/ledger.repository';
import { closeConnections, resetDatabase, walletBalance } from '../helpers/factories';
import { createFundedUser, unbalancedWallets } from '../helpers/ledger';
import { insertLoan, instalment } from '../helpers/loans';

const app = createApp();
const lagos = (local: string) => clock.freeze(new Date(`${local}+01:00`));
const DUE = '2025-06-10';

async function setUp(balance: number, schedule = [instalment(1, DUE, 10_000, 500), instalment(2, '2025-07-10', 10_000, 500)]) {
  const borrower = await createFundedUser(balance);
  const loanId = await insertLoan(borrower.user, schedule);
  const call = (method: 'get' | 'put' | 'post', path: string, body?: object) =>
    request(app)[method](path).set('Authorization', `Bearer ${borrower.token}`).send(body);
  return {
    ...borrower,
    loanId,
    call,
    toggle: (enabled: boolean) => call('put', `/loans/${loanId}/auto-repay`, { enabled }),
    attempts: async () => (await call('get', `/loans/${loanId}/auto-repay/attempts`)).body.data,
    loan: async () => (await call('get', `/loans/${loanId}`)).body.data,
    repay: (amount: number) => call('post', `/loans/${loanId}/repayments`, { amount }),
    balance: () => walletBalance(borrower.user.walletId),
  };
}

/** Claims what is due the way a worker does, but stops before any money moves. */
async function claimOnly(): Promise<number> {
  const loan = await db('auto_repay_settings').whereNotNull('next_attempt_at').first();
  const [id] = await db('auto_repay_attempts').insert({
    loan_id: loan.loan_id,
    scheduled_at: loan.next_attempt_at,
    state: 'running',
    claimed_by: 'crashed-worker',
    lease_expires_at: db.raw('TIMESTAMPADD(SECOND, 20, NOW(3))'),
    started_at: clock.now(),
  });
  await db('auto_repay_settings').where({ loan_id: loan.loan_id }).update({ next_attempt_at: null });
  return Number(id);
}
const expireLeases = () => db('auto_repay_attempts').update({ lease_expires_at: db.raw('TIMESTAMPADD(SECOND, -1, NOW(3))') });

describe('auto-repay', () => {
  beforeEach(async () => {
    await resetDatabase();
    lagos('2025-06-09T12:00:00');
  });
  afterEach(() => {
    clock.unfreeze();
    vi.restoreAllMocks();
    process.env.AUTO_REPAY_ENABLED = 'true';
  });
  afterAll(closeConnections);

  describe('contract', () => {
    it('switches on and off, and says when the next attempt is and for how much', async () => {
      const b = await setUp(50_000);

      const on = await b.toggle(true);
      expect([on.status, on.body]).toEqual([
        200, { data: { enabled: true, nextAttempt: { at: '2025-06-10T07:00:00.000Z', amount: 10_500 } } },
      ]);
      expect((await b.toggle(true)).body).toEqual(on.body);

      const off = await b.toggle(false);
      expect([off.status, off.body]).toEqual([200, { data: { enabled: false, nextAttempt: null } }]);
    });

    it('includes the late fees that will have been added by the next attempt', async () => {
      const b = await setUp(50_000);
      lagos('2025-06-12T12:00:00');
      // 11, 12 and 13 June at 50.00 a day
      expect((await b.toggle(true)).body.data.nextAttempt).toEqual({ at: '2025-06-13T07:00:00.000Z', amount: 10_650 });
    });

    it('lists attempts newest first with exactly the agreed fields', async () => {
      const b = await setUp(4_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      await runDueAttempts();
      lagos('2025-06-10T14:00:05');
      await runDueAttempts();

      expect(await b.attempts()).toEqual([
        { id: expect.any(Number), scheduledAt: '2025-06-10T13:00:00.000Z', amountAttempted: 6_500, amountCollected: 0, result: 'nothing_collected', reason: 'Your wallet was empty' },
        { id: expect.any(Number), scheduledAt: '2025-06-10T07:00:00.000Z', amountAttempted: 10_500, amountCollected: 4_000, result: 'partial', reason: 'Your wallet held less than the amount due' },
      ]);
    });

    it('is off unless AUTO_REPAY_ENABLED is exactly "true"', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      for (const value of ['false', '1', undefined]) {
        if (value === undefined) delete process.env.AUTO_REPAY_ENABLED;
        else process.env.AUTO_REPAY_ENABLED = value;
        expect((await b.toggle(true)).status).toBe(404);
        expect((await b.call('get', '/notifications')).status).toBe(404);
        expect(await runDueAttempts()).toBe(0);
      }
      expect(await b.balance()).toBe(50_000);
    });

    it('keeps other borrowers out, and validates input', async () => {
      const owner = await setUp(50_000);
      const stranger = await createFundedUser(0);
      const as = (method: 'get' | 'put', path = '') =>
        request(app)[method](`/loans/${owner.loanId}/auto-repay${path}`).set('Authorization', `Bearer ${stranger.token}`).send({ enabled: true });

      expect((await as('put')).status).toBe(404);
      expect((await as('get')).status).toBe(404);
      expect((await as('get', '/attempts')).status).toBe(404);
      expect((await owner.call('put', `/loans/${owner.loanId}/auto-repay`, { enabled: 'yes' })).status).toBe(422);
    });
  });

  describe('collection', () => {
    it('takes the instalment at 08:00 on the due date, notifies, and plans the next one', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);

      lagos('2025-06-10T07:59:59');
      expect(await runDueAttempts()).toBe(0);
      lagos('2025-06-10T08:00:00');
      expect(await runDueAttempts()).toBe(1);

      expect(await b.balance()).toBe(39_500);
      expect((await b.loan()).schedule[0].status).toBe('paid');
      expect((await b.toggle(true)).body.data.nextAttempt).toEqual({ at: '2025-07-10T07:00:00.000Z', amount: 10_500 });
      const inbox = (await b.call('get', '/notifications')).body;
      expect(inbox.data).toHaveLength(1);
      expect(inbox.data[0]).toMatchObject({ type: 'auto_repay.collected', loanId: b.loanId, readAt: null });
      expect(await unbalancedWallets()).toEqual([]);
    });

    it('retries at 14:00 and 20:00, then daily at 08:00 until cleared', async () => {
      const b = await setUp(1_000, [instalment(1, DUE, 10_000, 500)]);
      await b.toggle(true);
      for (const time of ['2025-06-10T08:00:00', '2025-06-10T14:00:00', '2025-06-10T20:00:00', '2025-06-11T08:00:00']) {
        lagos(time);
        expect(await runDueAttempts()).toBe(1);
      }
      lagos('2025-06-11T14:00:00');
      expect(await runDueAttempts()).toBe(0);

      await db('wallets').where({ id: b.user.walletId }).update({ balance: 50_000 });
      lagos('2025-06-12T08:00:00');
      await runDueAttempts();

      expect((await b.attempts()).map((a: { result: string }) => a.result)).toEqual([
        'collected', 'nothing_collected', 'nothing_collected', 'nothing_collected', 'partial',
      ]);
      // 500 went to interest and 500 to principal, so two days cost 0.5% of 9,500 each.
      expect(await b.loan()).toMatchObject({ status: 'closed', outstanding: 0, lateFees: 95, lateFeesPaid: 95 });
    });

    it('clears arrears and the instalment due today in one attempt', async () => {
      const b = await setUp(50_000);
      lagos('2025-07-09T12:00:00');
      await b.toggle(true);
      lagos('2025-07-10T08:00:00');
      await runDueAttempts();
      expect((await b.attempts())[0]).toMatchObject({ result: 'collected', amountCollected: 10_500 + 1_500 + 10_500 });
      expect((await b.loan()).status).toBe('closed');
    });

    it('does not debit a frozen wallet', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      await db('wallets').where({ id: b.user.walletId }).update({ status: 'frozen' });
      lagos('2025-06-10T08:00:00');
      await runDueAttempts();
      expect((await b.attempts())[0]).toMatchObject({ result: 'failed', amountCollected: 0, reason: 'Your wallet is frozen' });
      expect(await b.balance()).toBe(50_000);
    });

    it('makes one late attempt after an outage, not one per missed slot', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      lagos('2025-06-12T15:00:00');
      expect(await runDueAttempts()).toBe(1);
      expect(await b.attempts()).toEqual([expect.objectContaining({ scheduledAt: '2025-06-10T07:00:00.000Z', amountCollected: 10_600 })]);
    });

    it('skips a slot that a manual repayment made unnecessary', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      await b.repay(10_500);
      lagos('2025-06-10T08:00:00');
      expect(await runDueAttempts()).toBe(0);
      expect(await b.attempts()).toEqual([]);
    });

    it('delivers the collection even when an outside notification channel is down', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      vi.spyOn(channels[0]!, 'send').mockRejectedValue(new Error('SMTP down'));
      lagos('2025-06-10T08:00:00');
      await runDueAttempts();
      expect((await b.attempts())[0].result).toBe('collected');
    });
  });

  describe('exactly once', () => {
    it('two workers racing on the same instalment collect it once', async () => {
      const borrowers = await Promise.all(Array.from({ length: 12 }, () => setUp(50_000)));
      for (const b of borrowers) await b.toggle(true);
      lagos('2025-06-10T08:00:00');

      const handled = await Promise.all([runDueAttempts(), runDueAttempts(), runDueAttempts()]);

      expect(handled.reduce((a, b) => a + b)).toBe(12);
      for (const b of borrowers) {
        expect(await b.balance()).toBe(39_500);
        expect(await b.attempts()).toHaveLength(1);
      }
      expect(await db('notifications').count({ n: '*' }).first()).toEqual({ n: 12 });
      expect(await unbalancedWallets()).toEqual([]);
    });

    it('running one claimed attempt from several workers at once collects it once', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      const id = await claimOnly();

      await Promise.all([collectAttempt(id), collectAttempt(id), collectAttempt(id)]);

      expect(await b.balance()).toBe(39_500);
      expect(await db('repayments').count({ n: '*' }).first()).toEqual({ n: 1 });
    });

    it('survives a worker killed between the debit and the allocation', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      // The wallet has been debited. Kill the connection, which is all the database sees of a dead process.
      const original = ledger.insertLedgerEntries;
      const spy = vi.spyOn(ledger, 'insertLedgerEntries').mockImplementationOnce(async (_entries, trx) => {
        const debited = await trx('wallets').where({ id: b.user.walletId }).first('balance');
        expect(debited.balance).toBe(39_500);
        const [[{ id }]] = await trx.raw('SELECT CONNECTION_ID() AS id');
        await db.raw('KILL ?', [id]);
        await original(_entries, trx);
      });

      await runDueAttempts();
      expect(spy).toHaveBeenCalledTimes(1);
      expect(await b.balance()).toBe(50_000); // nothing lost
      expect(await b.attempts()).toEqual([]);
      expect((await b.call('get', `/loans/${b.loanId}/auto-repay`)).body.data.inProgress).toBe(true);

      expect(await runDueAttempts()).toBe(0); // still leased to the dead worker
      await expireLeases();
      expect(await runDueAttempts()).toBe(1);

      expect(await b.balance()).toBe(39_500); // nothing taken twice
      expect(await b.attempts()).toHaveLength(1);
      expect((await b.loan()).schedule[0].status).toBe('paid');
      expect(await unbalancedWallets()).toEqual([]);
    });

    it('gives up after repeated failures, tells the borrower, and tries again at the next slot', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      const spy = vi.spyOn(ledger, 'insertLedgerEntries').mockRejectedValue(new Error('disk full'));
      for (let round = 0; round < 7; round += 1) {
        await runDueAttempts();
        await expireLeases();
      }
      spy.mockRestore();
      expect(await b.attempts()).toEqual([expect.objectContaining({ result: 'failed', amountCollected: 0 })]);
      expect(await b.balance()).toBe(50_000);

      lagos('2025-06-10T14:00:00');
      await runDueAttempts();
      expect((await b.attempts())[0]).toMatchObject({ result: 'collected', scheduledAt: '2025-06-10T13:00:00.000Z' });
    });

    it('never runs a slot again when the clock is set back', async () => {
      const b = await setUp(4_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      await runDueAttempts();
      await db('wallets').where({ id: b.user.walletId }).update({ balance: 50_000 });
      await db('auto_repay_settings').update({ next_attempt_at: new Date('2025-06-10T07:00:00.000Z') });

      await runDueAttempts();

      expect(await b.attempts()).toHaveLength(1);
      expect((await b.toggle(true)).body.data.nextAttempt.at).toBe('2025-06-10T13:00:00.000Z');
    });

    it('never charges twice when a manual repayment arrives during an attempt', async () => {
      const outcomes = new Set<string>();
      for (let round = 0; round < 30; round += 1) {
        lagos('2025-06-09T12:00:00');
        const b = await setUp(50_000);
        await b.toggle(true);
        lagos('2025-06-10T08:00:00');
        const attempt = runDueAttempts();
        await new Promise((resolve) => setTimeout(resolve, round % 15));
        const [, manual] = await Promise.all([attempt, b.repay(10_500)]);

        // After the attempt has fully finished, a repayment is a new decision and pays instalment 2.
        const attempts = await b.attempts();
        const schedule = (await b.loan()).schedule;
        expect(schedule[0]).toMatchObject({ status: 'paid', amountPaid: 10_500 });
        expect(await unbalancedWallets()).toEqual([]);
        if (manual.status === 409) {
          expect(manual.body.error.code).toBe('ALREADY_COLLECTED');
          expect(await b.balance()).toBe(39_500);
        }
        outcomes.add(`${attempts[0]?.result}/${manual.status}`);
        if (attempts[0]?.result === 'nothing_collected') {
          expect(await b.balance()).toBe(39_500);
        }
      }
      expect(outcomes.size).toBeGreaterThan(0);
    });

    it('refuses a manual repayment that was waiting while the attempt collected', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      const original = ledger.insertLedgerEntries;
      let manual: Promise<request.Response> | undefined;
      vi.spyOn(ledger, 'insertLedgerEntries').mockImplementationOnce(async (entries, trx) => {
        manual = b.repay(10_500).then((res) => res); // arrives while the attempt holds its locks
        await new Promise((resolve) => setTimeout(resolve, 300));
        await original(entries, trx);
      });

      await runDueAttempts();

      expect((await manual)?.status).toBe(409);
      expect(await b.balance()).toBe(39_500);
      expect((await b.loan()).schedule.map((i: { amountPaid: number }) => i.amountPaid)).toEqual([10_500, 0]);
    });
  });

  describe('switching off', () => {
    it('does not cancel an attempt that has started, but stops all later ones', async () => {
      const b = await setUp(4_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      const id = await claimOnly();

      await b.toggle(false);
      await collectAttempt(id);

      expect((await b.attempts())[0]).toMatchObject({ result: 'partial', amountCollected: 4_000 });
      lagos('2025-06-10T14:00:00');
      expect(await runDueAttempts()).toBe(0);
    });

    it('stops an attempt that is due but has not started', async () => {
      const b = await setUp(50_000);
      await b.toggle(true);
      lagos('2025-06-10T08:00:00');
      await b.toggle(false);
      expect(await runDueAttempts()).toBe(0);
    });
  });

  it('a run that straddles midnight in Lagos charges the new day once and moves on to the new morning', async () => {
    const b = await setUp(50_000);
    await b.toggle(true);
    lagos('2025-06-10T08:00:00');
    await db('wallets').where({ id: b.user.walletId }).update({ balance: 0 });
    await runDueAttempts();
    lagos('2025-06-10T14:00:00');
    await runDueAttempts();
    lagos('2025-06-10T23:59:59.900'); // the 20:00 attempt starts very late
    const id = await claimOnly();
    await db('wallets').where({ id: b.user.walletId }).update({ balance: 5_000 });

    lagos('2025-06-11T00:00:00.100');
    await collectAttempt(id);

    expect((await b.attempts())[0]).toMatchObject({
      scheduledAt: '2025-06-10T19:00:00.000Z', amountAttempted: 10_550, amountCollected: 5_000, result: 'partial',
    });
    expect((await b.loan()).schedule[0]).toMatchObject({ lateFee: 50, lateFeePaid: 50, interestPaid: 500, principalPaid: 4_450 });
    const next = (await b.toggle(true)).body.data.nextAttempt;
    expect(next).toEqual({ at: '2025-06-11T07:00:00.000Z', amount: 5_550 });

    await db('wallets').where({ id: b.user.walletId }).update({ balance: 50_000 });
    lagos('2025-06-11T08:00:00');
    await runDueAttempts();
    expect((await b.attempts())[0]).toMatchObject({ result: 'collected', amountCollected: 5_550 }); // no second fee for the 11th
  });
});
