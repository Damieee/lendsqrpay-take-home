import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('ledger_entries', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.bigInteger('wallet_id').unsigned().notNullable();
    table.enum('direction', ['credit', 'debit']).notNullable();
    table.decimal('amount', 18, 2).notNullable();
    table
      .enum('category', ['funding', 'transfer_in', 'transfer_out', 'transfer_fee', 'loan_disbursement', 'loan_repayment'])
      .notNullable();
    table.string('reference', 50).notNullable();
    table.bigInteger('counterparty_wallet_id').unsigned().nullable();
    table.string('narration', 140).nullable();
    table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    table.index(['reference'], 'idx_ledger_reference');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('ledger_entries');
}
