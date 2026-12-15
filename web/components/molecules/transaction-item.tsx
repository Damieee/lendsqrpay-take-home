import { ArrowDownLeft, ArrowUpRight } from 'lucide-react';
import { Money } from '@/components/atoms/money';
import { categoryLabel, formatDateTime } from '@/lib/format';
import type { Transaction } from '@/lib/types';
import { cn } from '@/lib/utils';

export function TransactionItem({ transaction }: { transaction: Transaction }) {
  const credit = transaction.direction === 'credit';
  const Icon = credit ? ArrowDownLeft : ArrowUpRight;
  const title = transaction.counterparty?.name ?? categoryLabel(transaction.category);
  const subtitle = transaction.counterparty
    ? [categoryLabel(transaction.category), transaction.narration].filter(Boolean).join(' · ')
    : transaction.narration && transaction.narration !== title
      ? transaction.narration
      : '';

  return (
    <li className="flex items-center gap-4 py-3.5">
      <span
        className={cn(
          'grid size-10 shrink-0 place-items-center rounded-full',
          credit ? 'bg-success/10 text-success' : 'bg-muted text-muted-foreground',
        )}
      >
        <Icon className="size-4" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-medium">{title}</p>
        <p className="truncate text-[13px] text-muted-foreground">
          {subtitle || transaction.reference}
        </p>
      </div>
      <div className="text-right">
        <Money amount={transaction.amount} sign={transaction.direction} className="text-[15px] font-medium" />
        <p className="text-[12px] text-muted-foreground">{formatDateTime(transaction.createdAt)}</p>
      </div>
    </li>
  );
}
