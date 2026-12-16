import path from 'node:path';
import type { Knex } from 'knex';
import { db } from './knex';
import { createMigrationSource } from './migration-source';
import { logger } from '../lib/logger';

const TABLE_NAME = 'knex_migrations';
const migrationConfig = {
  migrationSource: createMigrationSource(path.join(__dirname, 'migrations')),
  tableName: TABLE_NAME,
};

const isContract = (name: string) => name.includes('_contract_');

/**
 * Everything except contract migrations that have not run yet. Ones that did run stay in the list,
 * because Knex refuses to continue when an applied migration is missing from its source.
 */
async function safeDuringRollout(): Promise<{ config: Knex.MigratorConfig; held: string[] }> {
  const source = migrationConfig.migrationSource;
  const [completed] = (await db.migrate.list(migrationConfig)) as [{ name: string }[], unknown];
  const done = new Set(completed.map((migration) => migration.name));
  const held = (file: string) => isContract(file) && !done.has(source.getMigrationName(file));
  const all = await source.getMigrations([]);
  return {
    config: {
      tableName: TABLE_NAME,
      migrationSource: { ...source, getMigrations: async () => all.filter((file) => !held(file)) },
    },
    held: all.filter(held).map((file) => source.getMigrationName(file)),
  };
}

async function main(): Promise<void> {
  const command = process.argv[2] ?? 'latest';

  if (command === 'latest') {
    const { config, held } = await safeDuringRollout();
    const [batch, applied] = await db.migrate.latest(config);
    logger.info({ batch, applied, heldForContractStep: held }, 'migrations applied');
  } else if (command === 'contract') {
    const [batch, applied] = await db.migrate.latest(migrationConfig);
    logger.info({ batch, applied }, 'contract migrations applied');
  } else if (command === 'rollback') {
    const [batch, rolledBack] = await db.migrate.rollback(migrationConfig);
    logger.info({ batch, rolledBack }, 'migrations rolled back');
  } else if (command === 'status') {
    const [completed, pending] = await db.migrate.list(migrationConfig);
    logger.info({ completed: completed.length, pending: pending.length }, 'migration status');
  } else {
    throw new Error(`Unknown migrate command: ${command}`);
  }
}

if (require.main === module) {
  main()
    .catch((error) => {
      logger.error({ err: error }, 'migration failed');
      process.exitCode = 1;
    })
    .finally(() => db.destroy());
}

export { migrationConfig };
