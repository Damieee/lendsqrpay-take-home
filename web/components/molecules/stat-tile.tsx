import type { ReactNode } from 'react';
import { Skeleton } from '@/components/atoms/skeleton';
import { cn } from '@/lib/utils';

interface StatTileProps {
  label: string;
  value: ReactNode;
  caption?: ReactNode;
  loading?: boolean;
  className?: string;
}

export function StatTile({ label, value, caption, loading, className }: StatTileProps) {
  return (
    <div className={cn('space-y-2', className)}>
      <p className="text-[13px] font-medium text-muted-foreground">{label}</p>
      {loading ? (
        <Skeleton className="h-9 w-40" />
      ) : (
        <p className="text-[32px] font-semibold leading-none tracking-tight">{value}</p>
      )}
      {caption ? <div className="text-[13px] text-muted-foreground">{caption}</div> : null}
    </div>
  );
}
