import axios, { isAxiosError } from 'axios';
import { config } from '../../config';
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
});

const lookups = new Map<string, KarmaResult>();

export async function checkKarma(identity: string): Promise<KarmaResult> {
  const cached = lookups.get(identity);
  if (cached) {
    return cached;
  }

  let result: KarmaResult;
  try {
    const { data } = await http.get<KarmaResponse>(`/verification/karma/${encodeURIComponent(identity)}`);
    result = {
      identity,
      blacklisted: Boolean(data.data),
      reason: data.data?.reason ?? null,
      checkedAt: clock.now().toISOString(),
    };
  } catch (error) {
    if (isAxiosError(error) && error.response?.status === 404) {
      result = { identity, blacklisted: false, reason: null, checkedAt: clock.now().toISOString() };
    } else {
      logger.error({ err: error, identity }, 'karma lookup failed');
      throw error;
    }
  }

  lookups.set(identity, result);
  return result;
}
