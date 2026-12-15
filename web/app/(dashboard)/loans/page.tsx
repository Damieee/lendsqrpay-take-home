'use client';

import { PageHeader } from '@/components/molecules/page-header';
import { LoanApplicationForm } from '@/components/organisms/loan-application-form';
import { LoansList } from '@/components/organisms/loans-list';
import { useLoans } from '@/hooks/use-loans';

export default function LoansPage() {
  const { data: loans, isPending, isError, refetch } = useLoans();
  const hasOpenLoan = loans?.some((loan) => loan.status !== 'closed');

  return (
    <div className="grid gap-8">
      <PageHeader title="Loans" description="Borrow up to ₦500,000 and repay over up to 6 months." />
      <div className="grid items-start gap-8 lg:grid-cols-[1fr_380px]">
        <LoansList loans={loans} isPending={isPending} isError={isError} onRetry={() => refetch()} />
        {!isPending && !hasOpenLoan ? <LoanApplicationForm /> : null}
      </div>
    </div>
  );
}
