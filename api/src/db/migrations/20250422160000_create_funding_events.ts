import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('funding_events', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.string('provider', 30).notNullable();
    table.string('provider_reference', 80).notNullable();
    table.bigInteger('wallet_id').unsigned().notNullable().references('id').inTable('wallets');
    table.decimal('amount', 18, 2).notNullable();
    table.json('payload').notNullable();
    table.timestamp('received_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    table.unique(['provider', 'provider_reference'], { indexName: 'uq_funding_provider_reference' });
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('funding_events');
}
