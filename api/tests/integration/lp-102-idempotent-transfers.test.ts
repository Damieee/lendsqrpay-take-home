import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { clock } from '../../src/lib/clock';
import * as idempotency from '../../src/modules/idempotency/idempotency.repository';
import * as ledger from '../../src/modules/wallets/ledger.repository';
import { closeConnections, resetDatabase, walletBalance } from '../helpers/factories';
import { createFundedUser, unbalancedWallets } from '../helpers/ledger';

const app = createApp();
let KEY = '';
let run = 0;

const transfer = (token: string, body: object, key = KEY) =>
  request(app).post('/wallet/transfers').set('Authorization', `Bearer ${token}`).set('Idempotency-Key', key).send(body);

describe('LP-102: one Idempotency-Key moves money once', () => {
  beforeEach(async () => {
    await resetDatabase();
    KEY = `lp-102-retry-key-${(run += 1)}`;
  });
  afterEach(() => {
    vi.restoreAllMocks();
    clock.unfreeze();
  });
  afterAll(closeConnections);

  it('debits once when the same request arrives ten times at once', async () => {
    const sender = await createFundedUser(50_000);
    const receiver = await createFundedUser(0);
    const body = { accountNumber: receiver.accountNumber, amount: 1_000 };

    const responses = await Promise.all(Array.from({ length: 10 }, () => transfer(sender.token, body)));

    expect(await walletBalance(sender.user.walletId)).toBe(48_990);
    expect(await db('transfers').count({ n: '*' }).first()).toEqual({ n: 1 });
    expect(responses.some((res) => res.status === 201)).toBe(true);
    for (const res of responses) {
      if (res.status !== 201) {
        expect(res.status).toBe(409);
        expect(res.body.error.code).toBe('IDEMPOTENCY_REQUEST_IN_PROGRESS');
      }
    }
    expect(new Set(responses.filter((r) => r.status === 201).map((r) => r.body.data.reference)).size).toBe(1);
  });

  it('answers 409 at once while the first request is still running', async () => {
    const sender = await createFundedUser(50_000);
    const receiver = await createFundedUser(0);
    const body = { accountNumber: receiver.accountNumber, amount: 1_000 };
    const blocker = await db.transaction();
    await blocker('wallets').where({ id: sender.user.walletId }).forUpdate().first();

    const first = transfer(sender.token, body).then((res) => res);
    await new Promise((resolve) => setTimeout(resolve, 300));
    const second = await Promise.race([
      transfer(sender.token, body).then((res) => res),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2_000)),
    ]);
    await blocker.rollback();

    expect(second?.status).toBe(409);
    expect(second?.body.error.code).toBe('IDEMPOTENCY_REQUEST_IN_PROGRESS');
    expect((await first).status).toBe(201);
    expect(await walletBalance(sender.user.walletId)).toBe(48_990);
  });

  it('does not debit again if the process dies right after the money moved', async () => {
    const sender = await createFundedUser(50_000);
    const receiver = await createFundedUser(0);
    const body = { accountNumber: receiver.accountNumber, amount: 1_000 };
    // Saving the response fails: the transfer must not survive without it.
    const save = 'completeClaim' in idempotency ? 'completeClaim' : ('storeResponse' as never);
    vi.spyOn(idempotency, save).mockRejectedValueOnce(new Error('process killed') as never);

    await transfer(sender.token, body);
    const retry = await transfer(sender.token, body);

    expect(retry.status).toBe(201);
    expect(await walletBalance(sender.user.walletId)).toBe(48_990);
    expect(await unbalancedWallets()).toEqual([]);
  });

  it('replays a 4xx with the same status and body, even after a top-up', async () => {
    const sender = await createFundedUser(500);
    const receiver = await createFundedUser(0);
    const body = { accountNumber: receiver.accountNumber, amount: 1_000 };

    const first = await transfer(sender.token, body);
    await db('wallets').where({ id: sender.user.walletId }).update({ balance: 50_000 });
    const retry = await transfer(sender.token, body);

    expect(first.status).toBe(422);
    expect(retry.status).toBe(422);
    expect(retry.body).toEqual(first.body);
    expect(await walletBalance(sender.user.walletId)).toBe(50_000);
  });

  it('rejects the key with a different body', async () => {
    const sender = await createFundedUser(50_000);
    const receiver = await createFundedUser(0);
    await transfer(sender.token, { accountNumber: receiver.accountNumber, amount: 99_000 }); // stored 4xx

    const res = await transfer(sender.token, { accountNumber: receiver.accountNumber, amount: 1_000 });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('IDEMPOTENCY_KEY_REUSED');
  });

  it('does not store a 5xx', async () => {
    const sender = await createFundedUser(50_000);
    const receiver = await createFundedUser(0);
    const body = { accountNumber: receiver.accountNumber, amount: 1_000 };
    vi.spyOn(ledger, 'insertLedgerEntries').mockRejectedValueOnce(new Error('connection lost'));

    expect((await transfer(sender.token, body)).status).toBe(500);
    expect((await transfer(sender.token, body)).status).toBe(201);
  });

  it('forgets a key after 24 hours, by the business clock', async () => {
    const sender = await createFundedUser(50_000);
    const receiver = await createFundedUser(0);
    const body = { accountNumber: receiver.accountNumber, amount: 1_000 };
    const start = new Date('2026-03-01T09:00:00.000Z');

    clock.freeze(start);
    const first = await transfer(sender.token, body);
    clock.freeze(new Date(start.getTime() + 24 * 3_600_000 - 1));
    const replay = await transfer(sender.token, body);
    clock.freeze(new Date(start.getTime() + 24 * 3_600_000));
    const fresh = await transfer(sender.token, body);

    expect(replay.body).toEqual(first.body);
    expect(fresh.status).toBe(201);
    expect(fresh.body.data.reference).not.toBe(first.body.data.reference);
  });

  it('replays responses stored by the previous version, whose table holds duplicate keys', async () => {
    const sender = await createFundedUser(50_000);
    const receiver = await createFundedUser(0);
    const body = { accountNumber: receiver.accountNumber, amount: 1_000 };
    const legacy = {
      user_id: sender.user.id,
      idempotency_key: KEY,
      request_hash: idempotency.hashRequest(body),
      response_status: 201,
      response_body: JSON.stringify({ data: { reference: 'TRF-OLD' } }),
    };
    await db('idempotency_keys').insert([legacy, legacy]);

    const res = await transfer(sender.token, body);

    expect(res.status).toBe(201);
    expect(res.body.data.reference).toBe('TRF-OLD');
    expect(await walletBalance(sender.user.walletId)).toBe(50_000);
  });
});
