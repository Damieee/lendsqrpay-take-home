import type { Knex } from 'knex';

/**
 * Part B, expand step. Only adds tables, so the previous version does not notice.
 *
 * `late_fee_accruals` holds one row per instalment per Lagos day, with everything needed to work the
 * amount out again. The unique key is what makes charging a day twice impossible.
 * `repayment_allocations` records how each repayment was split. It is the only record of fees paid.
 */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasTable('late_fee_accruals'))) {
    await knex.schema.createTable('late_fee_accruals', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table.bigInteger('loan_id').unsigned().notNullable().references('id').inTable('loans');
      table.tinyint('instalment_number').unsigned().notNullable();
      table.date('fee_date').notNullable();
      table.decimal('unpaid_principal', 18, 2).notNullable();
      table.decimal('daily_rate', 6, 4).notNullable();
      table.decimal('cap', 18, 2).notNullable();
      table.decimal('amount', 18, 2).notNullable();
      table.string('rule', 30).notNullable();
      table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
      table.unique(['loan_id', 'instalment_number', 'fee_date'], { indexName: 'uq_late_fee_day' });
    });
  }
  if (!(await knex.schema.hasTable('repayment_allocations'))) {
    await knex.schema.createTable('repayment_allocations', (table) => {
      table.bigIncrements('id').unsigned().primary();
      table.bigInteger('repayment_id').unsigned().notNullable().references('id').inTable('repayments');
      table.bigInteger('loan_id').unsigned().notNullable();
      table.tinyint('instalment_number').unsigned().notNullable();
      table.decimal('late_fee', 18, 2).notNullable();
      table.decimal('interest', 18, 2).notNullable();
      table.decimal('principal', 18, 2).notNullable();
      table.timestamp('created_at', { precision: 3 }).notNullable().defaultTo(knex.raw('CURRENT_TIMESTAMP(3)'));
      table.unique(['repayment_id', 'instalment_number'], { indexName: 'uq_allocation_repayment_instalment' });
      table.index(['loan_id', 'instalment_number'], 'idx_allocation_loan_instalment');
    });
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.schema.dropTable('repayment_allocations');
  await knex.schema.dropTable('late_fee_accruals');
}
