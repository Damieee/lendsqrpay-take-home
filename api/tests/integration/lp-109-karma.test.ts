import http from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { clock } from '../../src/lib/clock';
import { closeConnections, createUserWithWallet, resetDatabase } from '../helpers/factories';

/** A Karma API that can be slow, down, or change its mind, like tools/adjutor-mock. */
const karma = { mode: 'ok' as 'ok' | 'error' | 'hang' | 'drip', blacklist: new Set<string>(), lookups: [] as string[] };
const server = http.createServer((req, res) => {
  const identity = decodeURIComponent((req.url ?? '').split('/').pop() ?? '');
  karma.lookups.push(identity);
  if (karma.mode === 'hang') return;
  if (karma.mode === 'drip') {
    res.writeHead(200, { 'content-type': 'application/json' });
    const timer = setInterval(() => res.write(' '), 200); // never idle, never finished
    res.on('close', () => clearInterval(timer));
    return;
  }
  const listed = karma.blacklist.has(identity);
  res.writeHead(karma.mode === 'error' ? 503 : listed ? 200 : 404, { 'content-type': 'application/json' });
  res.end(JSON.stringify({ status: 'x', message: 'x', data: listed ? { karma_identity: identity, reason: 'Loan default' } : null }));
});

vi.mock('../../src/config', async (original) => {
  const module = await original<typeof import('../../src/config')>();
  return { config: { ...module.config, adjutor: { ...module.config.adjutor, baseUrl: 'http://127.0.0.1:4919/v2', apiKey: 'test' } } };
});

const app = createApp();
const signup = (n: number) =>
  request(app).post('/auth/signup').send({
    firstName: 'Ada',
    lastName: 'Obi',
    email: `ada${n}@example.ng`,
    phone: `0803123450${n}`,
    password: 'SuperSecret1',
  });
const borrow = (token: string) =>
  request(app).post('/loans').set('Authorization', `Bearer ${token}`).send({ principal: 20_000, tenureMonths: 1 });

describe('LP-109: Karma being slow does not take signup down', () => {
  beforeAll(() => new Promise<void>((resolve) => server.listen(4919, '127.0.0.1', resolve)));
  beforeEach(async () => {
    await resetDatabase();
    Object.assign(karma, { mode: 'ok', lookups: [] });
    karma.blacklist.clear();
  });
  afterEach(() => clock.unfreeze());
  afterAll(async () => {
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await closeConnections();
  });

  it.each(['hang', 'drip', 'error'] as const)('answers a signup within 5 seconds when Karma is in %s mode', async (mode) => {
    expect((server.address() as AddressInfo).port).toBe(4919);
    karma.mode = mode;
    const startedAt = Date.now();

    const res = await Promise.race([
      signup(1),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 5_000)),
    ]);

    expect(Date.now() - startedAt).toBeLessThan(5_000);
    expect(res?.status).toBe(503);
    expect(res?.body.error.code).toBe('IDENTITY_CHECK_UNAVAILABLE');
    expect(await db('users').count({ n: '*' }).first()).toEqual({ n: 0 });
    karma.mode = 'ok';
    expect((await signup(1)).status).toBe(201); // nothing was half created, so trying again works
  });

  it('does not lend to someone blacklisted since the last check', async () => {
    const session = await signup(2);
    karma.blacklist.add('ada2@example.ng');
    clock.freeze(new Date(Date.now() + 61 * 60_000));

    expect((await borrow(session.body.data.token)).status).toBe(403);
  });

  it('does not lend when only the phone number is blacklisted', async () => {
    const session = await signup(3);
    karma.blacklist.add('08031234503');

    expect((await borrow(session.body.data.token)).status).toBe(403);
  });

  it('does not lend when Karma cannot be reached', async () => {
    const borrower = await createUserWithWallet(0);
    karma.mode = 'error';

    expect((await borrow(borrower.token)).status).toBe(503);
    expect(await db('loans').count({ n: '*' }).first()).toEqual({ n: 0 });
  });
});
