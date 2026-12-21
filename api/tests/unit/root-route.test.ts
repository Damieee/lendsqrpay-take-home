import request from 'supertest';

async function rootWith(webAppUrl: string | undefined) {
  vi.resetModules();
  if (webAppUrl !== undefined) {
    vi.stubEnv('WEB_APP_URL', webAppUrl);
  }
  const { createApp } = await import('../../src/app');
  const { db } = await import('../../src/db/knex');
  const res = await request(createApp()).get('/');
  await db.destroy();
  return res;
}

describe('API root address', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('says the API is running and points to the dashboard', async () => {
    const res = await rootWith('https://app.example.com');

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      service: 'LendsqrPay API',
      status: 'running',
      app: 'https://app.example.com',
      health: '/health/ready',
    });
    expect(res.body.message).toContain('https://app.example.com');
  });

  it('still answers when the dashboard address is not configured', async () => {
    const res = await rootWith(undefined);

    expect(res.status).toBe(200);
    expect(res.body.app).toBeNull();
  });
});
