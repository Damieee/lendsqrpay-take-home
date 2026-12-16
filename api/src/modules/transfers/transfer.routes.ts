import { Router } from 'express';
import { ValidationError } from '../../lib/errors';
import { requireUser } from '../../middleware/authenticate';
import { rateLimit } from '../../middleware/rate-limit';
import { input, validate } from '../../middleware/validate';
import { runIdempotent } from '../idempotency/idempotency.service';
import { createTransferSchema, idempotencyKeySchema } from './transfer.schemas';
import { createTransfer } from './transfer.service';

export const transferRouter = Router();

transferRouter.post(
  '/',
  rateLimit({ name: 'transfers', limit: 30, windowSeconds: 60, key: (req) => String(req.user?.id) }),
  validate('body', createTransferSchema),
  async (req, res) => {
    const user = requireUser(req);
    const parsedKey = idempotencyKeySchema.safeParse(req.header('idempotency-key'));
    if (!parsedKey.success) {
      throw new ValidationError([{ path: 'Idempotency-Key', message: 'A valid Idempotency-Key header is required' }]);
    }
    const key = parsedKey.data;
    const body = input(req, 'body', createTransferSchema);

    const result = await runIdempotent({ userId: user.id, key, payload: body, requestId: String(req.id) }, 201, async (save) => {
      const receipt = await createTransfer(user, body, (trx, saved) => save(trx, { data: saved }));
      return { data: receipt };
    });

    if (result.replayed) {
      res.setHeader('Idempotent-Replayed', 'true');
    }
    res.status(result.status).json(result.body);
  },
);
