import type { Knex } from 'knex';
import { alignStoredSchedules } from '../repairs/align-schedules';

/** LP-103. Not wrapped in one transaction, so it never holds locks on more than one small batch of loans. */
export const config = { transaction: false };

export async function up(knex: Knex): Promise<void> {
  await alignStoredSchedules(knex);
}

export async function down(): Promise<void> {
  // The old values were wrong; there is nothing to go back to.
}
