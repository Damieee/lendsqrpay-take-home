import type { Knex } from 'knex';
import { alignStoredSchedules } from '../repairs/align-schedules';

/** LP-103 again, for loans the previous version created between the first repair and being drained. */
export const config = { transaction: false };

export async function up(knex: Knex): Promise<void> {
  await alignStoredSchedules(knex);
}

export async function down(): Promise<void> {}
