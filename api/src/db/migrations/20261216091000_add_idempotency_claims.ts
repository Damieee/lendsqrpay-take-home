import type { Knex } from 'knex';

/**
 * LP-102. Lets a request claim its Idempotency-Key before any money moves.
 *
 * A plain UNIQUE (user_id, idempotency_key) cannot be added: production already holds duplicate
 * keys (that is the bug), and the previous version, still serving during the deploy, can add more.
 * `claim_key` is only written by this version, so legacy rows stay NULL and never collide.
 * Every column has a default, so the previous version's inserts keep working.
 */
export async function up(knex: Knex): Promise<void> {
  if (!(await knex.schema.hasColumn('idempotency_keys', 'claim_key'))) {
    await knex.raw(`ALTER TABLE idempotency_keys
      ADD COLUMN claim_key VARCHAR(100) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin NULL,
      ADD COLUMN claim_token CHAR(36) NULL,
      ADD COLUMN state ENUM('processing', 'completed') NOT NULL DEFAULT 'completed',
      ADD COLUMN lease_expires_at TIMESTAMP(3) NULL,
      ALGORITHM=INSTANT`);
  }
  const [existing] = await knex.raw("SHOW INDEX FROM idempotency_keys WHERE Key_name = 'uq_idempotency_claim'");
  if (existing.length === 0) {
    await knex.raw(`ALTER TABLE idempotency_keys
      ADD UNIQUE INDEX uq_idempotency_claim (user_id, claim_key), ALGORITHM=INPLACE, LOCK=NONE`);
  }
}

export async function down(knex: Knex): Promise<void> {
  await knex.raw('ALTER TABLE idempotency_keys DROP INDEX uq_idempotency_claim');
  await knex.raw(`ALTER TABLE idempotency_keys
    DROP COLUMN claim_key, DROP COLUMN claim_token, DROP COLUMN state, DROP COLUMN lease_expires_at`);
}
