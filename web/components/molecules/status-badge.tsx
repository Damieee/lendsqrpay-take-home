import { Badge } from '@/components/atoms/badge';
import type { Instalment, LoanStatus } from '@/lib/types';

const loanStatus: Record<LoanStatus, { label: string; variant: 'brand' | 'destructive' | 'secondary' }> = {
  active: { label: 'Active', variant: 'brand' },
  overdue: { label: 'Overdue', variant: 'destructive' },
  closed: { label: 'Repaid', variant: 'secondary' },
};

export function LoanStatusBadge({ status }: { status: LoanStatus }) {
  const { label, variant } = loanStatus[status];
  return <Badge variant={variant}>{label}</Badge>;
}

export function InstalmentStatusBadge({ instalment }: { instalment: Pick<Instalment, 'status' | 'overdue'> }) {
  if (instalment.status === 'paid') {
    return <Badge variant="success">Paid</Badge>;
  }
  if (instalment.overdue) {
    return <Badge variant="destructive">Overdue</Badge>;
  }
  if (instalment.status === 'partially_paid') {
    return <Badge variant="warning">Part paid</Badge>;
  }
  return <Badge variant="secondary">Upcoming</Badge>;
}
