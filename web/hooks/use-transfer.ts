'use client';

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useCallback, useState } from 'react';
import { api } from '@/lib/api-client';
import type { TransferReceipt } from '@/lib/types';

export interface TransferValues {
  accountNumber: string;
  amount: number;
  narration?: string;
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
  });

  return { ...mutation, rotateKey };
}
