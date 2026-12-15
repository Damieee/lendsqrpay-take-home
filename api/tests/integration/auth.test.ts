import request from 'supertest';
import { vi } from 'vitest';
import { createApp } from '../../src/app';
import { db } from '../../src/db/knex';
import { closeConnections, resetDatabase } from '../helpers/factories';

vi.mock('../../src/integrations/adjutor/karma.client', () => ({
  checkKarma: vi.fn(async (identity: string) => ({
    identity,
    blacklisted: identity === 'fraud@example.ng',
    reason: identity === 'fraud@example.ng' ? 'Loan default' : null,
    checkedAt: new Date().toISOString(),
  })),
}));

const app = createApp();

const signupBody = {
  firstName: 'Ada',
  lastName: 'Obi',
  email: 'ada.obi@example.ng',
  phone: '08031234567',
  password: 'SuperSecret1',
};

describe('auth', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('signs up a new user and creates a wallet', async () => {
    const res = await request(app).post('/auth/signup').send(signupBody);

    expect(res.status).toBe(201);
    expect(res.body.data.token).toEqual(expect.any(String));
    expect(res.body.data.user.accountNumber).toMatch(/^\d{10}$/);
    expect(await db('wallets').count({ count: '*' }).first()).toEqual({ count: 1 });
  });

  it('rejects blacklisted identities', async () => {
    const res = await request(app)
      .post('/auth/signup')
      .send({ ...signupBody, email: 'fraud@example.ng' });

    expect(res.status).toBe(403);
  });

  it('rejects duplicate accounts', async () => {
    await request(app).post('/auth/signup').send(signupBody);
    const res = await request(app).post('/auth/signup').send(signupBody);

    expect(res.status).toBe(409);
  });

  it('logs in with the right password only', async () => {
    await request(app).post('/auth/signup').send(signupBody);

    const ok = await request(app).post('/auth/login').send({ email: signupBody.email, password: signupBody.password });
    const bad = await request(app).post('/auth/login').send({ email: signupBody.email, password: 'wrong-password' });

    expect(ok.status).toBe(200);
    expect(bad.status).toBe(401);
  });
});
