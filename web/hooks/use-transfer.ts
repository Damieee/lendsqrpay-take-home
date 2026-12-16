'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { api, ApiError } from '@/lib/api-client';
import type { TransferReceipt } from '@/lib/types';

export interface TransferValues {
  accountNumber: string;
  amount: number;
  narration?: string;
}

/**
 * A 4xx is the final answer for its key: the API replays it for 24 hours, so the next attempt needs a
 * new key. After a network error, a 5xx or "still processing" the transfer may have gone through, so
 * the same key must be used again.
 */
function isFinalAnswer(error: unknown): boolean {
  return (
    error instanceof ApiError &&
    error.status >= 400 &&
    error.status < 500 &&
    error.status !== 429 &&
    error.code !== 'IDEMPOTENCY_REQUEST_IN_PROGRESS'
  );
}

export function useTransfer() {
  const queryClient = useQueryClient();
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const rotateKey = useCallback(() => setIdempotencyKey(crypto.randomUUID()), []);

  const mutation = useMutation({
    mutationFn: async (values: TransferValues) =>
      (
        await api.post<{ data: TransferReceipt }>('/wallet/transfers', values, {
          headers: { 'Idempotency-Key': idempotencyKey },
          retries: 2,
        })
      ).data,
    onSuccess: () => {
      rotateKey();
      void queryClient.invalidateQueries({ queryKey: ['wallet'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
    onError: (error) => {
      if (isFinalAnswer(error)) {
        rotateKey();
      }
    },
  });

  return { ...mutation, rotateKey };
}
