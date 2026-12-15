import { Router } from 'express';
import { AppError, ValidationError } from '../../lib/errors';
import { requireUser } from '../../middleware/authenticate';
import { rateLimit } from '../../middleware/rate-limit';
import { input, validate } from '../../middleware/validate';
import { findStoredResponse, hashRequest, storeResponse } from '../idempotency/idempotency.repository';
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
    const requestHash = hashRequest(body);

    const stored = await findStoredResponse(user.id, key);
    if (stored) {
      if (stored.requestHash !== requestHash) {
        throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used with a different request');
      }
      res.setHeader('Idempotent-Replayed', 'true');
      res.status(stored.status).json(stored.body);
      return;
    }

    const receipt = await createTransfer(user, body);
    const responseBody = { data: receipt };
    await storeResponse(user.id, key, { requestHash, status: 201, body: responseBody });

    res.status(201).json(responseBody);
  },
);
