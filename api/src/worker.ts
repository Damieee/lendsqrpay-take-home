import { config } from './config';
import { db } from './db/knex';
import { logger } from './lib/logger';
import { accrueLateFees } from './jobs/accrue-late-fees';
import { markOverdueLoans } from './jobs/mark-overdue-loans';
import { runDueAttempts } from './modules/auto-repay/auto-repay.runner';

let stopping = false;

/**
 * Repeats `work`, starting each round `intervalMs` after the previous one ended, so a slow round never
 * overlaps itself. Every job is safe to run in several workers at once.
 */
function every(intervalMs: number, name: string, work: () => Promise<unknown>) {
  let wake: () => void = () => undefined;
  const done = (async () => {
    while (!stopping) {
      try {
        await work();
      } catch (error) {
        logger.error({ err: error, job: name }, 'worker job failed');
      }
      if (!stopping) {
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, intervalMs);
          wake = () => {
            clearTimeout(timer);
            resolve();
          };
        });
      }
    }
  })();
  return { done, wake: () => wake() };
}

async function main(): Promise<void> {
  await db.raw('SELECT 1');
  logger.info({ autoRepay: config.autoRepay.enabled }, 'worker started');

  const loops = [
    every(config.jobs.overdueSweepIntervalMs, 'daily-status', async () => {
      await markOverdueLoans();
      await accrueLateFees();
    }),
    // Polls the business clock instead of sleeping until 08:00, so it follows CLOCK_START and needs
    // no recovery after a restart.
    every(config.autoRepay.pollIntervalMs, 'auto-repay', () => runDueAttempts(() => stopping)),
  ];

  const shutdown = async (signal: string) => {
    if (stopping) {
      return;
    }
    stopping = true;
    logger.info({ signal }, 'worker shutting down, finishing attempts in progress');
    setTimeout(() => process.exit(1), 15_000).unref();
    loops.forEach((loop) => loop.wake());
    await Promise.all(loops.map((loop) => loop.done));
    await db.destroy();
    process.exit(0);
  };

  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
}

main().catch((error) => {
  logger.fatal({ err: error }, 'worker failed to start');
  process.exit(1);
});
