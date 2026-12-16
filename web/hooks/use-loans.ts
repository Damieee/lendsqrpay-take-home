'use client';

import { useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api-client';
import type { LoanDetail, LoanSummary } from '@/lib/types';

export function useLoans() {
  return useQuery({
    queryKey: ['loans'],
    queryFn: async () => (await api.get<{ data: LoanSummary[] }>('/loans')).data,
  });
}

export function useLoan(loanId: number) {
  return useQuery({
    queryKey: ['loan', loanId],
    queryFn: async ({ signal }) => (await api.get<{ data: LoanDetail }>(`/loans/${loanId}`, { signal })).data,
    staleTime: 0,
  });
}

export function useApplyForLoan() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (values: { principal: number; tenureMonths: number }) =>
      (await api.post<{ data: LoanDetail }>('/loans', values)).data,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['loans'] });
      void queryClient.invalidateQueries({ queryKey: ['wallet'] });
      void queryClient.invalidateQueries({ queryKey: ['transactions'] });
    },
  });
}

/** Everything a movement of money on a loan can change. */
export function refreshAfterRepayment(queryClient: QueryClient): void {
  for (const queryKey of [['loan'], ['loans'], ['auto-repay'], ['wallet'], ['transactions']]) {
    void queryClient.invalidateQueries({ queryKey });
  }
}

export function useRepayLoan(loanId: number) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (amount: number) =>
      (
        await api.post<{ data: { reference: string; amount: number; loan: LoanDetail } }>(
          `/loans/${loanId}/repayments`,
          { amount },
        )
      ).data,
    onSuccess: async ({ loan }) => {
      // Stop a read that started before the repayment from landing after it and restoring the old figures.
      await queryClient.cancelQueries({ queryKey: ['loan', loanId] });
      queryClient.setQueryData(['loan', loanId], loan);
      refreshAfterRepayment(queryClient);
    },
    // A lost response or a refusal can both mean that the figures on screen are out of date.
    onError: () => refreshAfterRepayment(queryClient),
  });
}
