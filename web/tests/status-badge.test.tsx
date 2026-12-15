import { render, screen } from '@testing-library/react';
import { InstalmentStatusBadge, LoanStatusBadge } from '@/components/molecules/status-badge';

describe('status badges', () => {
  it('labels loan states', () => {
    render(<LoanStatusBadge status="closed" />);
    expect(screen.getByText('Repaid')).toBeInTheDocument();
  });

  it('shows paid instalments as paid even if the date has passed', () => {
    render(<InstalmentStatusBadge instalment={{ status: 'paid', overdue: true }} />);
    expect(screen.getByText('Paid')).toBeInTheDocument();
  });

  it('flags overdue instalments', () => {
    render(<InstalmentStatusBadge instalment={{ status: 'pending', overdue: true }} />);
    expect(screen.getByText('Overdue')).toBeInTheDocument();
  });
});
