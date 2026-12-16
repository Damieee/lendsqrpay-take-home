import type { Knex } from 'knex';
import { AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { errorBody } from '../../middleware/error-handler';
import {
  claimKey,
  completeClaim,
  hashRequest,
  releaseClaim,
  RequestInProgressError,
} from './idempotency.repository';

interface IdempotentRequest {
  userId: number;
  key: string;
  payload: unknown;
  requestId: string;
}

export interface IdempotentResponse {
  status: number;
  body: unknown;
  replayed: boolean;
}

/** Call with the success body, inside the transaction that does the work. */
export type SaveResponse = (trx: Knex.Transaction, body: unknown) => Promise<void>;

/**
 * Runs `work` at most once per key and answers repeats from the stored response.
 * 4xx answers are stored, 5xx are not.
 */
export async function runIdempotent<T>(
  { userId, key, payload, requestId }: IdempotentRequest,
  successStatus: number,
  work: (save: SaveResponse) => Promise<T>,
): Promise<IdempotentResponse> {
  const result = await claimKey(userId, key, hashRequest(payload));
  if (result.outcome === 'replay') {
    return { status: result.response.status, body: result.response.body, replayed: true };
  }
  if (result.outcome === 'reused') {
    throw new AppError(422, 'IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was used with a different request');
  }
  if (result.outcome === 'in_progress') {
    throw new RequestInProgressError();
  }

  const { claim } = result;
  try {
    const body = await work((trx, success) => completeClaim(claim, { status: successStatus, body: success }, trx));
    return { status: successStatus, body, replayed: false };
  } catch (error) {
    if (error instanceof AppError && error.status < 500 && !(error instanceof RequestInProgressError)) {
      const body = errorBody(error, requestId);
      await completeClaim(claim, { status: error.status, body });
      return { status: error.status, body, replayed: false };
    }
    await releaseClaim(claim).catch((releaseError) =>
      logger.warn({ err: releaseError }, 'could not release idempotency claim, its lease will expire'),
    );
    throw error;
  }
}
