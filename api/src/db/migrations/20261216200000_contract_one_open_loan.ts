import type { Knex } from 'knex';

/**
 * LP-108, contract step: at most one open loan per borrower, enforced by the database.
 *
 * Runs after the previous version is drained. That version can still race two applications through,
 * and one such pair appearing between the UPDATE and the index build would fail the deploy.
 *
 * Production already holds borrowers with two open loans, both disbursed. Those are real debts, so
 * the later loan of each pair is marked as a known exception instead of being changed or closed.
 * Every step checks for itself, so a half-finished run can simply be started again.
 */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn('loans', 'open_loan_exception'))) {
    await knex.raw('ALTER TABLE loans ADD COLUMN open_loan_exception BOOLEAN NOT NULL DEFAULT FALSE, ALGORITHM=INSTANT');
  }

  await knex.raw(`
    UPDATE loans l
    JOIN (
      SELECT user_id, MIN(id) AS first_loan_id
      FROM loans WHERE status IN ('active', 'overdue')
      GROUP BY user_id HAVING COUNT(*) > 1
    ) d ON d.user_id = l.user_id AND l.id > d.first_loan_id
    SET l.open_loan_exception = TRUE
    WHERE l.status IN ('active', 'overdue')`);

  if (!(await knex.schema.hasColumn('loans', 'open_loan_user_id'))) {
    await knex.raw(`ALTER TABLE loans
      ADD COLUMN open_loan_user_id BIGINT UNSIGNED GENERATED ALWAYS AS
        (IF(status IN ('active', 'overdue') AND NOT open_loan_exception, user_id, NULL)) VIRTUAL,
      ALGORITHM=INSTANT`);
  }
  const [existing] = await knex.raw("SHOW INDEX FROM loans WHERE Key_name = 'uq_loans_one_open'");
  if (existing.length === 0) {
    await knex.raw('ALTER TABLE loans ADD UNIQUE INDEX uq_loans_one_open (open_loan_user_id), ALGORITHM=INPLACE, LOCK=NONE');
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE loans DROP INDEX uq_loans_one_open');
  await knex.raw('ALTER TABLE loans DROP COLUMN open_loan_user_id');
  await knex.raw('ALTER TABLE loans DROP COLUMN open_loan_exception');
}
