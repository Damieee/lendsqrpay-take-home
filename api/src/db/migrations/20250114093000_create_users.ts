import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('users', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.string('first_name', 80).notNullable();
    table.string('last_name', 80).notNullable();
    table.string('email', 191).notNullable().unique();
    table.string('phone', 20).notNullable().unique();
    table.string('password_hash', 100).notNullable();
    table.enum('status', ['active', 'suspended']).notNullable().defaultTo('active');
    table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    table
      .timestamp('updated_at', { precision: 3 })
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)'));
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('users');
}
