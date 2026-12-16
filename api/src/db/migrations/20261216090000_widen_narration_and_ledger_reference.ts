import type { Knex } from 'knex';

/**
 * LP-101. The API accepts notes of up to 200 characters and provider references of up to 80,
 * but the columns hold 140 and 64. The insert failed after the receiver had been credited.
 *
 * Both columns already need a two-byte length prefix in utf8mb4, so InnoDB only changes metadata:
 * no table copy and no write lock on the 50M row ledger. ALGORITHM/LOCK are spelled out so that the
 * statement fails instead of silently falling back to a blocking copy.
 */
export async function up(knex: Knex): Promise<void> {
  await knex.raw(`ALTER TABLE ledger_entries
    MODIFY narration VARCHAR(200) NULL,
    MODIFY reference VARCHAR(80) NOT NULL,
    ALGORITHM=INPLACE, LOCK=NONE`);
  await knex.raw('ALTER TABLE transfers MODIFY narration VARCHAR(200) NULL, ALGORITHM=INPLACE, LOCK=NONE');
}

export async function down(): Promise<void> {
  // Deliberately empty: narrowing would truncate notes and references saved since.
}
