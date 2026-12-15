import { Router } from 'express';
import { db } from '../../db/knex';
import { redis } from '../../db/redis';

export const healthRouter = Router();

healthRouter.get('/live', (_req, res) => {
  res.json({ status: 'ok' });
});

healthRouter.get('/ready', async (_req, res) => {
  const checks = await Promise.allSettled([db.raw('SELECT 1'), redis.ping()]);
  const [database, cache] = checks.map((check) => (check.status === 'fulfilled' ? 'up' : 'down'));
  const healthy = database === 'up' && cache === 'up';
  res.status(healthy ? 200 : 503).json({ status: healthy ? 'ok' : 'degraded', checks: { database, cache } });
});
