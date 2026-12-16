import { createHmac, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config';
import { AppError, UnauthorizedError } from '../lib/errors';
import { logger } from '../lib/logger';

const PREFIX = 'sha512=';

/** Checks `X-Provider-Signature: sha512=<hex>`, an HMAC-SHA512 of the raw request body. */
export function verifyProviderSignature(req: Request, _res: Response, next: NextFunction): void {
  const secret = config.webhooks.providerSecret;
  if (!secret) {
    if (config.isProduction) {
      // Refuse instead of trusting anyone. The provider retries for 24 hours, so no funding is lost.
      next(new AppError(503, 'WEBHOOK_NOT_CONFIGURED', 'Webhook signature verification is not configured'));
      return;
    }
    logger.warn('PROVIDER_WEBHOOK_SECRET is not set: accepting an unsigned webhook outside production');
    next();
    return;
  }

  const header = req.header('x-provider-signature') ?? '';
  const received = Buffer.from(header.startsWith(PREFIX) ? header.slice(PREFIX.length) : '', 'hex');
  const expected = createHmac('sha512', secret).update(req.rawBody ?? '').digest();
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    next(new UnauthorizedError('Invalid webhook signature'));
    return;
  }
  next();
}
