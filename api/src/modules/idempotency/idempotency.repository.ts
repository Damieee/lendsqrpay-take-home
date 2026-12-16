import { createHash, randomUUID } from 'node:crypto';
import { db, type Executor } from '../../db/knex';
import { clock } from '../../lib/clock';
import { ConflictError } from '../../lib/errors';

const WINDOW_MS = 24 * 60 * 60 * 1000;
const LEASE_SECONDS = 30;
const CLAIM_ATTEMPTS = 3;

export interface StoredResponse {
  requestHash: string;
  status: number;
  body: unknown;
}

/** Proof that this request owns the key. The token stops a request that lost its lease from finishing. */
export interface Claim {
  id: number;
  token: string;
}

export type ClaimResult =
  | { outcome: 'claimed'; claim: Claim }
  | { outcome: 'replay'; response: StoredResponse }
  | { outcome: 'reused' }
  | { outcome: 'in_progress' };

interface IdempotencyRow {
  id: number;
  user_id: number;
  claim_key: string | null;
  idempotency_key: string;
  request_hash: string;
  response_status: number;
  response_body: unknown;
  state: 'processing' | 'completed';
  created_at: Date;
}

export class RequestInProgressError extends ConflictError {
  constructor() {
    super('IDEMPOTENCY_REQUEST_IN_PROGRESS', 'A request with this Idempotency-Key is still being processed');
  }
}

export function hashRequest(payload: unknown): string {
  return createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

const isExpired = (row: IdempotencyRow) => clock.now().getTime() - row.created_at.getTime() >= WINDOW_MS;

function isDuplicateKey(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === 'ER_DUP_ENTRY';
}

function answerFrom(row: IdempotencyRow, requestHash: string): ClaimResult {
  if (row.request_hash !== requestHash) {
    return { outcome: 'reused' };
  }
  return {
    outcome: 'replay',
    response: {
      requestHash: row.request_hash,
      status: row.response_status,
      body: typeof row.response_body === 'string' ? JSON.parse(row.response_body) : row.response_body,
    },
  };
}

/**
 * A claim in progress is stored as the 409 it stands for, so the previous version of the API, which
 * replays whatever row it finds, also answers correctly during a rolling deploy.
 *
 * The lease uses the database clock, not `clock`: it measures whether a process is still alive,
 * which is not business time, and a process restarted with CLOCK_START jumps back in business time.
 */
function processingRow(requestHash: string, token: string, conn: Executor) {
  const pending = new RequestInProgressError();
  return {
    request_hash: requestHash,
    response_status: pending.status,
    response_body: JSON.stringify({ error: { code: pending.code, message: pending.message } }),
    state: 'processing',
    claim_token: token,
    lease_expires_at: conn.raw('TIMESTAMPADD(SECOND, ?, NOW(3))', [LEASE_SECONDS]),
    created_at: clock.now(),
  };
}

/** Claims a key before any work is done. Commits on its own, so a repeat sees the claim at once. */
export async function claimKey(userId: number, key: string, requestHash: string): Promise<ClaimResult> {
  const legacy = await db<IdempotencyRow>('idempotency_keys')
    .where({ user_id: userId, idempotency_key: key })
    .whereNull('claim_key')
    .orderBy('id', 'desc')
    .first();
  if (legacy && legacy.idempotency_key === key && !isExpired(legacy)) {
    return answerFrom(legacy, requestHash);
  }

  for (let attempt = 0; attempt < CLAIM_ATTEMPTS; attempt += 1) {
    const token = randomUUID();
    try {
      const [id] = await db('idempotency_keys').insert({
        user_id: userId,
        idempotency_key: key,
        claim_key: key,
        ...processingRow(requestHash, token, db),
      });
      return { outcome: 'claimed', claim: { id: Number(id), token } };
    } catch (error) {
      if (!isDuplicateKey(error)) {
        throw error;
      }
    }

    const result = await db.transaction(async (trx): Promise<ClaimResult | undefined> => {
      const row: (IdempotencyRow & { lease_active: number }) | undefined = await trx('idempotency_keys')
        .where({ user_id: userId, claim_key: key })
        .select('*', trx.raw('COALESCE(lease_expires_at > NOW(3), 0) AS lease_active'))
        .forUpdate()
        .first();
      if (!row) {
        return undefined; // released after a 5xx between our insert and this read: claim it again
      }
      if (row.state === 'completed' && !isExpired(row)) {
        return answerFrom(row, requestHash);
      }
      if (row.state === 'processing' && row.lease_active) {
        return row.request_hash === requestHash ? { outcome: 'in_progress' } : { outcome: 'reused' };
      }
      if (row.state === 'processing' && !isExpired(row) && row.request_hash !== requestHash) {
        return { outcome: 'reused' };
      }
      await trx('idempotency_keys').where({ id: row.id }).update(processingRow(requestHash, token, trx));
      return { outcome: 'claimed', claim: { id: row.id, token } };
    });
    if (result) {
      return result;
    }
  }
  return { outcome: 'in_progress' };
}

/**
 * Stores the final response. Pass the transaction that moved the money, so that both commit or
 * neither does. Throws if the claim was taken over, which rolls that transaction back.
 */
export async function completeClaim(
  claim: Claim,
  response: { status: number; body: unknown },
  conn: Executor = db,
): Promise<void> {
  const updated = await conn('idempotency_keys')
    .where({ id: claim.id, claim_token: claim.token, state: 'processing' })
    .update({ state: 'completed', response_status: response.status, response_body: JSON.stringify(response.body) });
  if (updated !== 1) {
    throw new RequestInProgressError();
  }
}

/** Frees the key after a 5xx. Does nothing if the work had in fact committed. */
export async function releaseClaim(claim: Claim): Promise<void> {
  await db('idempotency_keys').where({ id: claim.id, claim_token: claim.token, state: 'processing' }).delete();
}
