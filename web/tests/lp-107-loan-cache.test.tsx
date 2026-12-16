import { act, fireEvent, renderHook, screen, waitFor } from '@testing-library/react';
import { RepayForm } from '@/components/organisms/repay-form';
import { useLoan, useLoans } from '@/hooks/use-loans';
import { useTransactions, useWallet } from '@/hooks/use-wallet';
import type { LoanDetail } from '@/lib/types';
import { createTestClient, json, mockFetch, renderWithClient, withClient } from './helpers';

const loan = (id: number, amountPaid = 0): LoanDetail =>
  ({
    id,
    reference: `LN-${id}`,
    principal: 20_000,
    interest: 2_000,
    interestRate: 0.05,
    totalRepayable: 22_000,
    amountPaid,
    lateFees: 0,
    lateFeesPaid: 0,
    outstanding: 22_000 - amountPaid,
    tenureMonths: 2,
    status: 'active',
    nextDueDate: '2099-01-01',
    disbursedAt: '2025-01-01T00:00:00Z',
    closedAt: null,
    schedule: [
      { number: 1, dueDate: '2099-01-01', principal: 10_000, interest: 1_000, amount: 11_000, amountPaid: Math.min(amountPaid, 11_000), status: amountPaid >= 11_000 ? 'paid' : 'pending', paidAt: null, overdue: false, lateFee: 0, lateFeePaid: 0, interestPaid: 0, principalPaid: 0 },
      { number: 2, dueDate: '2099-02-01', principal: 10_000, interest: 1_000, amount: 11_000, amountPaid: 0, status: 'pending', paidAt: null, overdue: false, lateFee: 0, lateFeePaid: 0, interestPaid: 0, principalPaid: 0 },
    ],
  }) as LoanDetail;

describe('LP-107: the dashboard shows current data for the right loan', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('never shows one loan under the address of another', async () => {
    mockFetch((url) =>
      url.endsWith('/loans/1') ? json(200, { data: loan(1) }) : new Promise<Response>(() => undefined),
    );
    const { result, rerender } = renderHook(({ id }) => useLoan(id), {
      initialProps: { id: 1 },
      wrapper: withClient(createTestClient()),
    });
    await waitFor(() => expect(result.current.data?.id).toBe(1));

    rerender({ id: 2 });

    expect(result.current.data).toBeUndefined();
  });

  it('updates the loan, the loans list, the wallet and the history after a repayment', async () => {
    let paid = 0;
    const mock = mockFetch((url, init) => {
      if (init.method === 'POST') {
        paid = 11_000;
        return json(201, { data: { reference: 'RPY-1', amount: 11_000, loan: loan(1, paid) } });
      }
      if (url.endsWith('/loans')) return json(200, { data: [loan(1, paid)] });
      if (url.includes('/loans/1')) return json(200, { data: loan(1, paid) });
      if (url.includes('/transactions')) return json(200, { data: [], meta: { page: 1, limit: 10, total: paid ? 1 : 0, pages: 1 } });
      return json(200, { data: { balance: 50_000 - paid } });
    });
    const client = createTestClient();
    const { result } = renderHook(
      () => ({ loan: useLoan(1), loans: useLoans(), wallet: useWallet(), history: useTransactions(1) }),
      { wrapper: withClient(client) },
    );
    await waitFor(() => expect(result.current.history.data && result.current.wallet.data?.balance).toBe(50_000));
    await waitFor(() => expect(result.current.loan.data?.outstanding).toBe(22_000));

    renderWithClient(<RepayForm loan={loan(1)} />, client);
    fireEvent.click(screen.getByRole('button', { name: /^repay/i }));

    await waitFor(() => expect(result.current.wallet.data?.balance).toBe(39_000));
    expect(result.current.loan.data?.outstanding).toBe(11_000);
    await waitFor(() => expect(result.current.loans.data?.[0]?.outstanding).toBe(11_000));
    await waitFor(() => expect(result.current.history.data?.meta.total).toBe(1));
    expect(mock).toHaveBeenCalled();
    await act(async () => undefined);
  });
});
