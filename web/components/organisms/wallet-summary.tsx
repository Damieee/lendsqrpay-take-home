'use client';

import { ArrowLeftRight, Copy } from 'lucide-react';
import Link from 'next/link';
import { toast } from 'sonner';
import { Button } from '@/components/atoms/button';
import { Money } from '@/components/atoms/money';
import { ErrorState } from '@/components/molecules/error-state';
import { StatTile } from '@/components/molecules/stat-tile';
import { useWallet } from '@/hooks/use-wallet';

export function WalletSummary() {
  const { data: wallet, isPending, isError, refetch } = useWallet();

  if (isError) {
    return (
      <section className="rounded-2xl border">
        <ErrorState message="We could not load your wallet." onRetry={() => refetch()} />
      </section>
    );
  }

  return (
    <section className="flex flex-col gap-6 rounded-2xl border p-6 sm:flex-row sm:items-end sm:justify-between">
      <StatTile
        label="Available balance"
        loading={isPending}
        value={wallet ? <Money amount={wallet.balance} /> : null}
        caption={
          wallet ? (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 hover:text-foreground"
              onClick={() => {
                void navigator.clipboard.writeText(wallet.accountNumber);
                toast.success('Account number copied');
              }}
            >
              {wallet.accountNumber} · {wallet.accountName}
              <Copy className="size-3.5" />
            </button>
          ) : null
        }
      />
      <Button asChild variant="brand">
        <Link href="/transfers">
          <ArrowLeftRight />
          Send money
        </Link>
      </Button>
    </section>
  );
}
