import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE repayments MODIFY source ENUM('manual', 'auto_collect') NOT NULL DEFAULT 'manual'");
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw("ALTER TABLE repayments MODIFY source ENUM('manual') NOT NULL DEFAULT 'manual'");
}
