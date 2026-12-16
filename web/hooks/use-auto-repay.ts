'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { api, ApiError } from '@/lib/api-client';
import type { AutoRepay, AutoRepayAttempt } from '@/lib/types';
import { refreshAfterRepayment } from './use-loans';

const WHILE_RUNNING_MS = 2_000;
const IDLE_MS = 30_000;

/** The API answers 404 FEATURE_DISABLED when Auto-repay is not released. The screens then leave it out. */
export const isFeatureOff = (error: unknown) => error instanceof ApiError && error.code === 'FEATURE_DISABLED';

/**
 * Polls slowly while Auto-repay is on, and every two seconds while an attempt is running. The server says
 * which it is, because its clock decides when attempts start, not the browser's.
 */
export function useAutoRepay(loanId: number) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: ['auto-repay', loanId],
    queryFn: async ({ signal }) => (await api.get<{ data: AutoRepay }>(`/loans/${loanId}/auto-repay`, { signal })).data,
    staleTime: 0,
    refetchInterval: ({ state }) => (state.data?.inProgress ? WHILE_RUNNING_MS : state.data?.enabled ? IDLE_MS : false),
  });

  // An attempt that finished moved money. A change of the next slot means one ran between two polls.
  const { inProgress, nextAttempt } = query.data ?? {};
  const slot = inProgress ? 'running' : (nextAttempt?.at ?? null);
  const previous = useRef<string | null>(null);
  useEffect(() => {
    if (previous.current && slot !== 'running' && previous.current !== slot) {
      void queryClient.invalidateQueries({ queryKey: ['auto-repay-attempts', loanId] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      refreshAfterRepayment(queryClient);
    }
    previous.current = slot;
  }, [slot, loanId, queryClient]);

  return query;
}

export function useAutoRepayAttempts(loanId: number) {
  return useQuery({
    queryKey: ['auto-repay-attempts', loanId],
    queryFn: async ({ signal }) =>
      (await api.get<{ data: AutoRepayAttempt[] }>(`/loans/${loanId}/auto-repay/attempts`, { signal })).data,
    staleTime: 0,
  });
}

export function useSetAutoRepay(loanId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (enabled: boolean) =>
      (await api.put<{ data: Pick<AutoRepay, 'enabled' | 'nextAttempt'> }>(`/loans/${loanId}/auto-repay`, { enabled })).data,
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['auto-repay', loanId] }),
  });
}
