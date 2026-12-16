import axios, { isAxiosError } from 'axios';
import { config } from '../../config';
import { IdentityCheckUnavailableError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { clock } from '../../lib/clock';

export interface KarmaResult {
  identity: string;
  blacklisted: boolean;
  reason: string | null;
  checkedAt: string;
}

interface KarmaResponse {
  status: string;
  message: string;
  data: { karma_identity: string; reason: string | null } | null;
}

const http = axios.create({
  baseURL: config.adjutor.baseUrl,
  headers: { Authorization: `Bearer ${config.adjutor.apiKey}`, Accept: 'application/json' },
  maxContentLength: 100_000,
});

/**
 * Looks an identity up in the Karma blacklist, always live.
 *
 * Nothing is cached. Signup asks once per identity, so a cache never helped it, and a lending decision
 * must see today's blacklist: even a result within the one hour limit could miss a fresh listing.
 *
 * Throws IdentityCheckUnavailableError when there is no clear answer. Callers must refuse, never assume.
 */
export async function checkKarma(identity: string): Promise<KarmaResult> {
  const checkedAt = clock.now().toISOString();
  try {
    const { data } = await http.get<KarmaResponse>(`/verification/karma/${encodeURIComponent(identity)}`, {
      // A deadline for the whole call. axios' own `timeout` restarts whenever a byte arrives.
      signal: AbortSignal.timeout(config.adjutor.timeoutMs),
    });
    return { identity, blacklisted: Boolean(data.data), reason: data.data?.reason ?? null, checkedAt };
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 404) {
      return { identity, blacklisted: false, reason: null, checkedAt };
    }
    const cause = isAxiosError(error) ? { code: error.code, status: error.response?.status } : { err: error };
    logger.error(cause, 'karma lookup failed');
    throw new IdentityCheckUnavailableError();
  }
}
