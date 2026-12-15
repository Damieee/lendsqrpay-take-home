import type { NextFunction, Request, Response } from 'express';
import { redis } from '../db/redis';
import { TooManyRequestsError } from '../lib/errors';
import { logger } from '../lib/logger';

interface RateLimitOptions {
  name: string;
  limit: number;
  windowSeconds: number;
  key?: (req: Request) => string;
}

export function rateLimit({ name, limit, windowSeconds, key }: RateLimitOptions) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const identity = key ? key(req) : req.ip ?? 'unknown';
    const bucket = Math.floor(Date.now() / 1000 / windowSeconds);
    const redisKey = `rl:${name}:${identity}:${bucket}`;

    try {
      const [[, count]] = (await redis.multi().incr(redisKey).expire(redisKey, windowSeconds).exec()) as [
        [Error | null, number],
        [Error | null, number],
      ];
      res.setHeader('X-RateLimit-Limit', limit);
      res.setHeader('X-RateLimit-Remaining', Math.max(0, limit - count));
      if (count > limit) {
        next(new TooManyRequestsError(windowSeconds));
        return;
      }
    } catch (error) {
      logger.warn({ err: error, name }, 'rate limiter unavailable, allowing request');
    }
    next();
  };
}
