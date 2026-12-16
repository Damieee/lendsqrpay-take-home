import type { Knex } from 'knex';

/**
 * Part C, expand step. New tables, and one enum value appended at the end, which is a metadata-only
 * change. The previous version never reads `repayments.source`.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE repayments
    MODIFY source ENUM('manual', 'auto_collect', 'auto_repay') NOT NULL DEFAULT 'manual', ALGORITHM=INSTANT`);

  if (!(await knex.schema.hasTable('auto_repay_settings'))) {
    await knex.schema.createTable('auto_repay_settings', (table) => {
      table.bigInteger('loan_id').unsigned().primary().references('id').inTable('loans');
      table.boolean('enabled').notNullable();
      // When the next attempt is due. NULL when switched off, or while an attempt is running.
      table.timestamp('next_attempt_at', { precision: 3 }).nullable();
      table.timestamp('updated_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
      table.index(['next_attempt_at'], 'idx_auto_repay_next_attempt');
    });
  }

  if (!(await knex.schema.hasTable('auto_repay_attempts'))) {
    await knex.schema.createTable('auto_repay_attempts', (table) => {
      table.bigIncrements('id').unsigned().primary();
      // No foreign key to loans: claiming would then lock loan rows, out of the lock order.
      table.bigInteger('loan_id').unsigned().notNullable().references('loan_id').inTable('auto_repay_settings');
      table.timestamp('scheduled_at', { precision: 3 }).notNullable();
      table.enum('state', ['running', 'finished']).notNullable();
      table.string('claimed_by', 80).notNullable();
      table.timestamp('lease_expires_at', { precision: 3 }).notNullable();
      table.tinyint('tries').unsigned().notNullable().defaultTo(1);
      table.decimal('amount_attempted', 18, 2).nullable();
      table.decimal('amount_collected', 18, 2).nullable();
      table.enum('result', ['collected', 'partial', 'nothing_collected', 'failed']).nullable();
      table.string('reason', 200).nullable();
      table.string('repayment_reference', 50).nullable();
      table.timestamp('started_at', { precision: 3 }).notNullable();
      table.timestamp('finished_at', { precision: 3 }).nullable();
      table.unique(['loan_id', 'scheduled_at'], { indexName: 'uq_attempt_loan_slot' });
      table.index(['state', 'lease_expires_at'], 'idx_attempt_state_lease');
    });
  }

  if (!(await knex.schema.hasTable('notifications'))) {
    await knex.schema.createTable('notifications', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table.bigInteger('user_id').unsigned().notNullable().references('id').inTable('users');
      table.string('type', 50).notNullable();
      table.string('title', 120).notNullable();
      table.string('body', 500).notNullable();
      table.bigInteger('loan_id').unsigned().nullable();
      // One notification per attempt, whatever happens.
      table.bigInteger('attempt_id').unsigned().nullable().unique('uq_notification_attempt');
      table.timestamp('read_at', { precision: 3 }).nullable();
      table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
      table.index(['user_id', 'id'], 'idx_notifications_user');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('notifications');
  await knex.schema.dropTable('auto_repay_attempts');
  await knex.schema.dropTable('auto_repay_settings');
}
