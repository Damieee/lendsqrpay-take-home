import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.alterTable('ledger_entries', (table) => {
    table.dropIndex(['reference'], 'idx_ledger_reference');
  });
  await knex.raw('ALTER TABLE ledger_entries MODIFY reference VARCHAR(64) NOT NULL');
  await knex.schema.alterTable('ledger_entries', (table) => {
    table.index(['reference', 'category'], 'idx_ledger_reference');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.alterTable('ledger_entries', (table) => {
    table.dropIndex(['reference', 'category'], 'idx_ledger_reference');
  });
  await knex.raw('ALTER TABLE ledger_entries MODIFY reference VARCHAR(50) NOT NULL');
  await knex.schema.alterTable('ledger_entries', (table) => {
    table.index(['reference'], 'idx_ledger_reference');
  });
}
