import path from 'node:path';
import knex from 'knex';
import { createMigrationSource } from '../../src/db/migration-source';

const migrationSource = createMigrationSource(path.resolve(__dirname, '../../src/db/migrations'), (file) => import(file));

export default async function setup(): Promise<() => Promise<void>> {
  const database = process.env.TEST_DB_NAME ?? 'lendsqrpay_test';
  const connection = {
    host: process.env.DB_HOST ?? '127.0.0.1',
    port: Number(process.env.DB_PORT ?? 3306),
    user: process.env.DB_USER ?? 'lendsqrpay',
    password: process.env.DB_PASSWORD ?? 'lendsqrpay',
    allowPublicKeyRetrieval: true,
  };

  const admin = knex({ client: 'mysql2', connection });
  await admin.raw('CREATE DATABASE IF NOT EXISTS ??', [database]);
  await admin.destroy();

  const testDb = knex({ client: 'mysql2', connection: { ...connection, database, timezone: 'Z' } });
  await testDb.migrate.latest({ migrationSource });
  await testDb.destroy();

  return async () => undefined;
}
