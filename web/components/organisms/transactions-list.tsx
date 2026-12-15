'use client';

import { Receipt } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/atoms/button';
import { Skeleton } from '@/components/atoms/skeleton';
import { EmptyState } from '@/components/molecules/empty-state';
import { ErrorState } from '@/components/molecules/error-state';
import { TransactionItem } from '@/components/molecules/transaction-item';
import { useTransactions } from '@/hooks/use-wallet';

export function TransactionsList() {
  const [page, setPage] = useState(1);
  const { data, isPending, isError, isPlaceholderData, refetch } = useTransactions(page);

  return (
    <section className="rounded-2xl border">
      <div className="flex items-center justify-between px-6 pt-5">
        <h2 className="text-base font-semibold">Transactions</h2>
        {data ? <p className="text-[13px] text-muted-foreground">{data.meta.total.toLocaleString()} total</p> : null}
      </div>

      {isPending ? (
        <ul className="divide-y px-6 py-2" aria-busy>
          {Array.from({ length: 5 }, (_, index) => (
            <li key={index} className="flex items-center gap-4 py-3.5">
              <Skeleton className="size-10 rounded-full" />
              <div className="flex-1 space-y-2">
                <Skeleton className="h-4 w-40" />
                <Skeleton className="h-3 w-24" />
              </div>
              <Skeleton className="h-4 w-20" />
            </li>
          ))}
        </ul>
      ) : isError ? (
        <ErrorState message="We could not load your transactions." onRetry={() => refetch()} />
      ) : data.data.length === 0 ? (
        <EmptyState icon={Receipt} title="No transactions yet" description="Fund your wallet to get started." />
      ) : (
        <>
          <ul className={`divide-y px-6 py-2 transition-opacity ${isPlaceholderData ? 'opacity-60' : ''}`}>
            {data.data.map((transaction) => (
              <TransactionItem key={transaction.id} transaction={transaction} />
            ))}
          </ul>
          <div className="flex items-center justify-between border-t px-6 py-4">
            <p className="text-[13px] text-muted-foreground">
              Page {data.meta.page} of {Math.max(data.meta.pages, 1)}
            </p>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>
                Previous
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={isPlaceholderData || page >= data.meta.pages}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </Button>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
