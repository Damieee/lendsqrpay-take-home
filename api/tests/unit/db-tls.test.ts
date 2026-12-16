import type { Knex } from 'knex';

async function connectionWith(ca: string): Promise<Knex.MySql2ConnectionConfig> {
  vi.resetModules();
  vi.stubEnv('DB_SSL_CA', ca);
  const { createKnexConfig, db } = await import('../../src/db/knex');
  await db.destroy();
  return createKnexConfig().connection as Knex.MySql2ConnectionConfig;
}

describe('database TLS', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('verifies the server against DB_SSL_CA when it is set', async () => {
    expect((await connectionWith('PEM')).ssl).toEqual({ ca: 'PEM', rejectUnauthorized: true });
  });

  it('leaves TLS off when DB_SSL_CA is empty', async () => {
    expect(await connectionWith('')).not.toHaveProperty('ssl');
  });
});
