import * as React from 'react';
import { cn } from '@/lib/utils';

interface SwitchProps extends Omit<React.ComponentProps<'button'>, 'role' | 'type'> {
  checked: boolean;
}

function Switch({ checked, className, ...props }: SwitchProps) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      data-slot="switch"
      className={cn(
        'inline-flex h-6 w-11 shrink-0 items-center rounded-full p-0.5 transition-colors outline-none focus-visible:ring-[3px] focus-visible:ring-ring/40 disabled:opacity-50',
        checked ? 'bg-brand' : 'bg-input',
        className,
      )}
      {...props}
    >
      <span className={cn('size-5 rounded-full bg-background shadow-sm transition-transform', checked && 'translate-x-5')} />
    </button>
  );
}

export { Switch };
