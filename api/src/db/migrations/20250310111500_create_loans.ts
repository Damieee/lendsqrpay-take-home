import type { Knex } from 'knex';

export async function up(knex: Knex): Promise<void> {
  await knex.schema.createTable('loans', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.string('reference', 50).notNullable().unique();
    table.bigInteger('user_id').unsigned().notNullable().references('id').inTable('users');
    table.bigInteger('wallet_id').unsigned().notNullable().references('id').inTable('wallets');
    table.decimal('principal', 18, 2).notNullable();
    table.decimal('interest_rate', 6, 4).notNullable();
    table.decimal('interest', 18, 2).notNullable();
    table.decimal('total_repayable', 18, 2).notNullable();
    table.decimal('amount_paid', 18, 2).notNullable().defaultTo(0);
    table.tinyint('tenure_months').unsigned().notNullable();
    table.enum('status', ['active', 'overdue', 'closed']).notNullable().defaultTo('active');
    table.json('schedule').notNullable();
    table.date('next_due_date').nullable();
    table.timestamp('disbursed_at', { precision: 3 }).notNullable();
    table.timestamp('closed_at', { precision: 3 }).nullable();
    table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    table
      .timestamp('updated_at', { precision: 3 })
      .notNullable()
      .defaultTo(knex.raw('CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3)'));
    table.index(['user_id', 'status'], 'idx_loans_user_status');
    table.index(['status', 'next_due_date'], 'idx_loans_status_due');
  });

  await knex.schema.createTable('repayments', (table) => {
    table.bigIncrements('id').unsigned().primary();
    table.string('reference', 50).notNullable().unique();
    table.bigInteger('loan_id').unsigned().notNullable().references('id').inTable('loans');
    table.bigInteger('wallet_id').unsigned().notNullable().references('id').inTable('wallets');
    table.decimal('amount', 18, 2).notNullable();
    table.enum('source', ['manual']).notNullable().defaultTo('manual');
    table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
    table.index(['loan_id', 'created_at'], 'idx_repayments_loan_created');
  });
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('repayments');
  await knex.schema.dropTable('loans');
}
