import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireUser } from '../../middleware/authenticate';
import { input, validate } from '../../middleware/validate';
import { requireAutoRepay } from '../auto-repay/auto-repay.routes';
import { listNotifications, markAllRead } from './notification.service';

const querySchema = z.object({ limit: z.coerce.number().int().min(1).max(100).default(50) });

export const notificationRouter = Router();

// Auto-repay is the only thing that notifies, so this is released together with it.
notificationRouter.use(requireAutoRepay, authenticate);

notificationRouter.get('/', validate('query', querySchema), async (req, res) => {
  res.json(await listNotifications(requireUser(req), input(req, 'query', querySchema).limit));
});

notificationRouter.post('/read', async (req, res) => {
  await markAllRead(requireUser(req));
  res.status(204).end();
});
