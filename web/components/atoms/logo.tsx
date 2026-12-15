import { cn } from '@/lib/utils';

export function Logo({ className }: { className?: string }) {
  return (
    <span className={cn('inline-flex items-center gap-2 text-[17px] font-semibold tracking-tight', className)}>
      <span className="grid size-7 place-items-center rounded-lg bg-brand text-[13px] font-bold text-brand-foreground">
        L
      </span>
      LendsqrPay
    </span>
  );
}
