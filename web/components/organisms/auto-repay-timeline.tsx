'use client';

import { CalendarClock } from 'lucide-react';
import { Skeleton } from '@/components/atoms/skeleton';
import { Spinner } from '@/components/atoms/spinner';
import { AttemptItem } from '@/components/molecules/attempt-item';
import { EmptyState } from '@/components/molecules/empty-state';
import { ErrorState } from '@/components/molecules/error-state';
import { isFeatureOff, useAutoRepay, useAutoRepayAttempts } from '@/hooks/use-auto-repay';

export function AutoRepayTimeline({ loanId }: { loanId: number }) {
  const { data: attempts, isPending, isError, error, refetch } = useAutoRepayAttempts(loanId);
  const { data: status } = useAutoRepay(loanId);

  if (isFeatureOff(error)) {
    return null;
  }

  return (
    <section className="rounded-2xl border" aria-labelledby="auto-repay-history">
      <h2 id="auto-repay-history" className="px-6 pt-5 text-base font-semibold">
        Auto-repay history
      </h2>
      {status?.inProgress ? (
        <p role="status" className="mx-6 mt-4 flex items-center gap-2 rounded-xl bg-muted px-4 py-3 text-sm">
          <Spinner />
          An attempt is in progress. This updates by itself.
        </p>
      ) : null}
      {isPending ? (
        <div className="space-y-3 p-6" role="status" aria-label="Loading attempts">
          <Skeleton className="h-12 w-full" />
          <Skeleton className="h-12 w-full" />
        </div>
      ) : isError ? (
        <ErrorState message="We could not load your Auto-repay history." onRetry={() => refetch()} />
      ) : attempts.length === 0 ? (
        <EmptyState
          icon={CalendarClock}
          title="No attempts yet"
          description="Every time Auto-repay tries to collect an instalment, it shows up here."
        />
      ) : (
        <ol className="divide-y px-6 py-2">
          {attempts.map((attempt) => (
            <AttemptItem key={attempt.id} attempt={attempt} />
          ))}
        </ol>
      )}
    </section>
  );
}
