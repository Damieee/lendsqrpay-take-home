import { createHmac } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../../src/app';
import { config } from '../../src/config';
import { closeConnections, createUserWithWallet, resetDatabase, walletBalance } from '../helpers/factories';

const app = createApp();
const SECRET = 'provider-test-secret';
const webhooks = config.webhooks as { providerSecret: string };
const original = webhooks.providerSecret;

const sign = (raw: string, secret = SECRET) => `sha512=${createHmac('sha512', secret).update(raw).digest('hex')}`;

// Spacing is deliberate: the signature covers the raw bytes, not the parsed object.
const payload = (accountNumber: string) =>
  `{ "event": "collection.successful",  "data": { "reference": "COL-SIG-1", "accountNumber": "${accountNumber}", "amount": 5000.00, "currency": "NGN", "paidAt": "2025-06-01T10:00:00.000Z" } }`;

const post = (raw: string, signature?: string) => {
  const req = request(app).post('/webhooks/funding').set('Content-Type', 'application/json');
  return (signature === undefined ? req : req.set('X-Provider-Signature', signature)).send(raw);
};

describe('funding webhook signature', () => {
  beforeEach(async () => {
    webhooks.providerSecret = SECRET;
    await resetDatabase();
  });
  afterAll(async () => {
    webhooks.providerSecret = original;
    await closeConnections();
  });

  it('credits a correctly signed call', async () => {
    const owner = await createUserWithWallet(0);
    const raw = payload(owner.accountNumber);

    const res = await post(raw, sign(raw));

    expect(res.status).toBe(200);
    expect(await walletBalance(owner.user.walletId)).toBe(5_000);
  });

  it.each([
    ['no signature', () => undefined],
    ['a signature made with another secret', (raw: string) => sign(raw, 'guess')],
    ['a malformed signature', () => 'sha512=zz'],
    ['a signature for a different body', (raw: string) => sign(raw.replace('5000.00', '1.00'))],
  ])('rejects %s without moving money', async (_name, signature) => {
    const owner = await createUserWithWallet(0);
    const raw = payload(owner.accountNumber);

    const res = await post(raw, signature(raw));

    expect(res.status).toBe(401);
    expect(await walletBalance(owner.user.walletId)).toBe(0);
  });
});
