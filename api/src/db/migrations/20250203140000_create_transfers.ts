import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('transfers', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.string('reference', 50).notNullable().unique();
    table.bigInteger('sender_wallet_id').unsigned().notNullable().references('id').inTable('wallets');
    table.bigInteger('receiver_wallet_id').unsigned().notNullable().references('id').inTable('wallets');
    table.decimal('amount', 18, 2).notNullable();
    table.decimal('fee', 18, 2).notNullable().defaultTo(0);
    table.string('narration', 140).nullable();
    table.enum('status', ['completed', 'failed']).notNullable();
    table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    table.index(['sender_wallet_id', 'created_at'], 'idx_transfers_sender_created');
  });

  await knex.schema.createTable('idempotency_keys', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.bigInteger('user_id').unsigned().notNullable();
    table.string('idempotency_key', 100).notNullable();
    table.string('request_hash', 64).notNullable();
    table.smallint('response_status').unsigned().notNullable();
    table.json('response_body').notNullable();
    table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    table.index(['user_id', 'idempotency_key'], 'idx_idempotency_user_key');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('idempotency_keys');
  await knex.schema.dropTable('transfers');
}
