'use client';

import { useEffect, useRef, useState } from 'react';
import { toast } from 'sonner';
import { Button } from '@/components/atoms/button';
import { Money } from '@/components/atoms/money';
import { Skeleton } from '@/components/atoms/skeleton';
import { Spinner } from '@/components/atoms/spinner';
import { Switch } from '@/components/atoms/switch';
import { ErrorState } from '@/components/molecules/error-state';
import { isFeatureOff, useAutoRepay, useSetAutoRepay } from '@/hooks/use-auto-repay';
import { formatLongDateTime } from '@/lib/format';
import type { PlannedAttempt } from '@/lib/types';

function Planned({ attempt }: { attempt: PlannedAttempt }) {
  return (
    <dl className="grid gap-2 rounded-xl bg-muted px-4 py-3 text-sm">
      <div className="flex justify-between gap-4">
        <dt className="text-muted-foreground">Next attempt</dt>
        <dd className="text-right">{formatLongDateTime(attempt.at)} (Lagos)</dd>
      </div>
      <div className="flex justify-between gap-4 font-medium">
        <dt>Amount</dt>
        <dd>
          <Money amount={attempt.amount} />
        </dd>
      </div>
    </dl>
  );
}

export function AutoRepayToggle({ loanId }: { loanId: number }) {
  const { data, isPending, isError, error, refetch } = useAutoRepay(loanId);
  const change = useSetAutoRepay(loanId);
  const [confirming, setConfirming] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (confirming) {
      confirmRef.current?.focus();
    }
  }, [confirming]);

  if (isFeatureOff(error)) {
    return null;
  }
  if (isPending) {
    return <Skeleton className="h-36 w-full rounded-2xl" />;
  }
  if (isError) {
    return (
      <section className="rounded-2xl border">
        <ErrorState message="We could not load Auto-repay." onRetry={() => refetch()} />
      </section>
    );
  }

  const { enabled, nextAttempt, ifEnabled, inProgress } = data;
  const turningOn = !enabled;
  const planned = turningOn ? ifEnabled : nextAttempt;

  const confirm = () =>
    change.mutate(turningOn, {
      onSuccess: (result) => {
        setConfirming(false);
        toast.success(result.enabled ? 'Auto-repay is on' : 'Auto-repay is off');
      },
      onError: (mutationError) => toast.error(mutationError.message),
    });

  return (
    <section className="grid gap-5 rounded-2xl border p-6" aria-labelledby="auto-repay-title">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <h2 id="auto-repay-title" className="text-base font-semibold">
            Auto-repay
          </h2>
          <p className="text-sm text-muted-foreground">We collect each instalment from your wallet when it is due.</p>
        </div>
        <Switch
          checked={enabled}
          aria-labelledby="auto-repay-title"
          disabled={change.isPending || confirming}
          onClick={() => {
            void refetch(); // confirm against current figures
            setConfirming(true);
          }}
        />
      </div>

      {confirming ? (
        <div
          role="alertdialog"
          aria-labelledby="auto-repay-confirm"
          className="grid gap-4"
          onKeyDown={(event) => event.key === 'Escape' && !change.isPending && setConfirming(false)}
        >
          <p id="auto-repay-confirm" className="text-sm font-medium">
            {turningOn ? 'Turn on Auto-repay?' : 'Turn off Auto-repay?'}
          </p>
          {planned ? <Planned attempt={planned} /> : null}
          <p className="text-[13px] text-muted-foreground">
            {turningOn
              ? 'If your wallet holds less than this, we take what is there and try again at 14:00 and 20:00 on the due date, then daily at 08:00.'
              : inProgress
                ? 'The attempt running now will finish. Nothing is collected after it.'
                : 'This attempt and all later ones are cancelled. Unpaid instalments are charged late fees.'}
          </p>
          <div className="flex gap-2">
            <Button ref={confirmRef} variant={turningOn ? 'brand' : 'destructive'} disabled={change.isPending} onClick={confirm}>
              {change.isPending ? <Spinner /> : null}
              {turningOn ? 'Turn on' : 'Turn off'}
            </Button>
            <Button variant="secondary" disabled={change.isPending} onClick={() => setConfirming(false)}>
              Cancel
            </Button>
          </div>
        </div>
      ) : enabled && nextAttempt ? (
        <Planned attempt={nextAttempt} />
      ) : null}
    </section>
  );
}
