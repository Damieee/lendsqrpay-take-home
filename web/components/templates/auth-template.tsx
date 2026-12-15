import type { ReactNode } from 'react';
import { Logo } from '@/components/atoms/logo';

interface AuthTemplateProps {
  title: string;
  description: string;
  children: ReactNode;
}

export function AuthTemplate({ title, description, children }: AuthTemplateProps) {
  return (
    <main className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <div className="flex flex-col px-6 py-8 sm:px-12">
        <Logo />
        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-8 py-12">
          <div className="space-y-2">
            <h1 className="text-[28px] font-semibold tracking-tight">{title}</h1>
            <p className="text-[15px] text-muted-foreground">{description}</p>
          </div>
          {children}
        </div>
      </div>
      <aside className="hidden flex-col justify-end bg-sidebar p-12 lg:flex">
        <div className="max-w-md space-y-4">
          <p className="text-[34px] font-semibold leading-tight tracking-tight">
            Borrow, repay and move money without the paperwork.
          </p>
          <p className="text-[15px] text-muted-foreground">
            One wallet for your loans and transfers. Clear fees, clear schedules.
          </p>
        </div>
      </aside>
    </main>
  );
}
