import type { Metadata } from 'next';
import { PageHeader } from '@/components/molecules/page-header';
import { TransferForm } from '@/components/organisms/transfer-form';

export const metadata: Metadata = { title: 'Send money' };

export default function TransfersPage() {
  return (
    <div className="grid max-w-xl gap-8">
      <PageHeader title="Send money" description="Transfer to any LendsqrPay account. Fees are 0.5%, from ₦10 up to ₦100." />
      <TransferForm />
    </div>
  );
}
