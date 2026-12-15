import request from 'supertest';
import { createApp } from '../../src/app';
import { closeConnections, createUserWithWallet, resetDatabase, walletBalance } from '../helpers/factories';

const app = createApp();

const event = (accountNumber: string, reference: string, amount: number) => ({
  event: 'collection.successful',
  data: {
    reference,
    accountNumber,
    amount,
    currency: 'NGN',
    sender: { name: 'Bola Ade', bank: 'GTBank' },
    paidAt: '2025-06-01T10:00:00.000Z',
  },
});

describe('POST /webhooks/funding', () => {
  beforeEach(resetDatabase);
  afterAll(closeConnections);

  it('credits the wallet once per provider reference', async () => {
    const owner = await createUserWithWallet(0);

    const first = await request(app).post('/webhooks/funding').send(event(owner.accountNumber, 'COL-100001', 15_000));
    const replay = await request(app).post('/webhooks/funding').send(event(owner.accountNumber, 'COL-100001', 15_000));

    expect(first.body.outcome).toBe('credited');
    expect(replay.body.outcome).toBe('duplicate');
    expect(await walletBalance(owner.user.walletId)).toBe(15_000);
  });

  it('ignores events for unknown accounts', async () => {
    const res = await request(app).post('/webhooks/funding').send(event('9000000000', 'COL-100002', 1_000));
    expect(res.body.outcome).toBe('unknown_account');
  });
});
