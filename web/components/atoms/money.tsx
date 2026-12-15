import { cn } from '@/lib/utils';
import { formatNaira } from '@/lib/format';

interface MoneyProps {
  amount: number;
  sign?: 'credit' | 'debit';
  className?: string;
}

export function Money({ amount, sign, className }: MoneyProps) {
  const prefix = sign === 'credit' ? '+' : sign === 'debit' ? '−' : '';
  return (
    <span
      className={cn('tabular-nums', sign === 'credit' && 'text-success', className)}
      data-testid="money"
    >
      {prefix}
      {formatNaira(amount)}
    </span>
  );
}
