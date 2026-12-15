import { render, screen } from '@testing-library/react';
import { TransactionItem } from '@/components/molecules/transaction-item';
import type { Transaction } from '@/lib/types';

const base: Transaction = {
  id: 1,
  direction: 'credit',
  amount: 2500,
  category: 'transfer_in',
  reference: 'TRF-1',
  narration: 'Rent',
  counterparty: { name: 'Bola Ade', accountNumber: '9000000003' },
  createdAt: '2025-06-01T10:00:00.000Z',
};

describe('TransactionItem', () => {
  it('shows the counterparty for transfers', () => {
    render(<ul><TransactionItem transaction={base} /></ul>);
    expect(screen.getByText('Bola Ade')).toBeInTheDocument();
    expect(screen.getByText('Transfer received · Rent')).toBeInTheDocument();
  });

  it('falls back to the category when there is no counterparty', () => {
    render(
      <ul>
        <TransactionItem transaction={{ ...base, category: 'funding', counterparty: null, narration: null }} />
      </ul>,
    );
    expect(screen.getByText('Wallet funding')).toBeInTheDocument();
  });
});
