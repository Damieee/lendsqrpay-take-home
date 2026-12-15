'use client';

import { ChevronRight, HandCoins } from 'lucide-react';
import Link from 'next/link';
import { Money } from '@/components/atoms/money';
import { Skeleton } from '@/components/atoms/skeleton';
import { EmptyState } from '@/components/molecules/empty-state';
import { ErrorState } from '@/components/molecules/error-state';
import { LoanStatusBadge } from '@/components/molecules/status-badge';
import { formatDate } from '@/lib/format';
import type { LoanSummary } from '@/lib/types';

interface LoansListProps {
  loans: LoanSummary[] | undefined;
  isPending: boolean;
  isError: boolean;
  onRetry: () => void;
}

export function LoansList({ loans, isPending, isError, onRetry }: LoansListProps) {
  return (
    <section className="rounded-2xl border">
      <h2 className="px-6 pt-5 text-base font-semibold">Your loans</h2>
      {isPending ? (
        <div className="space-y-3 p-6">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : isError ? (
        <ErrorState message="We could not load your loans." onRetry={onRetry} />
      ) : !loans?.length ? (
        <EmptyState icon={HandCoins} title="No loans yet" description="When you take a loan it will show up here." />
      ) : (
        <ul className="divide-y px-2 py-2">
          {loans.map((loan) => (
            <li key={loan.id}>
              <Link
                href={`/loans/${loan.id}`}
                className="flex items-center gap-4 rounded-xl px-4 py-4 transition-colors hover:bg-muted/60"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <p className="font-medium">
                      <Money amount={loan.principal} />
                    </p>
                    <LoanStatusBadge status={loan.status} />
                  </div>
                  <p className="text-[13px] text-muted-foreground">
                    {loan.reference} · {loan.tenureMonths} month{loan.tenureMonths > 1 ? 's' : ''}
                    {loan.nextDueDate ? ` · next due ${formatDate(loan.nextDueDate)}` : ''}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[13px] text-muted-foreground">Outstanding</p>
                  <Money amount={loan.outstanding} className="font-medium" />
                </div>
                <ChevronRight className="size-4 text-muted-foreground" />
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
