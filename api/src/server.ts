import { createApp } from './app';
import { config } from './config';
import { db } from './db/knex';
import { connectRedis, redis } from './db/redis';
import { logger } from './lib/logger';

async function main(): Promise<void> {
  await connectRedis();
  await db.raw('SELECT 1');

  const server = createApp().listen(config.port, () => {
    logger.info({ port: config.port, env: config.env }, 'lendsqrpay api listening');
  });
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  let shuttingDown = false;
  const shutdown = (signal: string) => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    logger.info({ signal }, 'shutting down');
    const force = setTimeout(() => process.exit(1), 15_000);
    force.unref();
    server.close(async () => {
      await Promise.allSettled([db.destroy(), redis.quit()]);
      process.exit(0);
    });
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ err: reason }, 'unhandled promise rejection');
  });
}

main().catch((error) => {
  logger.fatal({ err: error }, 'failed to start api');
  process.exit(1);
});
