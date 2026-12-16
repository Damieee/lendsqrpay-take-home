import { Badge } from '@/components/atoms/badge';
import { Money } from '@/components/atoms/money';
import { formatDateTime } from '@/lib/format';
import type { AttemptResult, AutoRepayAttempt } from '@/lib/types';

const results: Record<AttemptResult, { label: string; variant: 'success' | 'warning' | 'secondary' | 'destructive' }> = {
  collected: { label: 'Collected', variant: 'success' },
  partial: { label: 'Part collected', variant: 'warning' },
  nothing_collected: { label: 'Nothing collected', variant: 'secondary' },
  failed: { label: 'Failed', variant: 'destructive' },
};

export function AttemptItem({ attempt }: { attempt: AutoRepayAttempt }) {
  const { label, variant } = results[attempt.result];
  return (
    <li className="flex items-start justify-between gap-4 py-4">
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <time dateTime={attempt.scheduledAt} className="text-sm font-medium">
            {formatDateTime(attempt.scheduledAt)}
          </time>
          <Badge variant={variant}>{label}</Badge>
        </div>
        {attempt.reason ? <p className="text-[13px] text-muted-foreground">{attempt.reason}</p> : null}
      </div>
      <div className="shrink-0 text-right">
        <Money amount={attempt.amountCollected} className="text-sm font-medium" />
        <p className="text-[13px] text-muted-foreground">
          of <Money amount={attempt.amountAttempted} />
        </p>
      </div>
    </li>
  );
}
