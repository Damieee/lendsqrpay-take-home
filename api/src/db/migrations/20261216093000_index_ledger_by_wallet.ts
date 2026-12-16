import type { Knex } from 'knex';

/**
 * LP-105. The ledger has no index on wallet_id, so one page of history scans every wallet's rows.
 *
 * InnoDB appends the primary key, so (wallet_id, created_at) also covers the `id` tie-break and the
 * page is read in order without a sort. Built online: reads and writes continue on the 50M row table,
 * and the statement fails instead of blocking if that is not possible.
 */
export async function up(knex: Knex): Promise<void> {
  const [existing] = await knex.raw("SHOW INDEX FROM ledger_entries WHERE Key_name = 'idx_ledger_wallet_created'");
  if (existing.length === 0) {
    await knex.raw(`ALTER TABLE ledger_entries
      ADD INDEX idx_ledger_wallet_created (wallet_id, created_at), ALGORITHM=INPLACE, LOCK=NONE`);
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE ledger_entries DROP INDEX idx_ledger_wallet_created');
}
