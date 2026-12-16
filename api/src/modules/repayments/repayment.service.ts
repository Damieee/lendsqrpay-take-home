import type { Knex } from 'knex';
import { withTransaction } from '../../db/transaction';
import { clock } from '../../lib/clock';
import { isPastDue } from '../../lib/dates';
import { BusinessRuleError, NotFoundError } from '../../lib/errors';
import { generateReference } from '../../lib/ids';
import { roundMoney, sumMoney } from '../../lib/money';
import type { AuthenticatedUser } from '../auth/auth.types';
import { accrueFees, loadFees, outstandingOn, type InstalmentPosition, type LoanPosition } from '../loans/loan.position';
import { presentLoanDetail } from '../loans/loan.presenter';
import type { Instalment, LoanRow } from '../loans/loan.types';
import { allocateRepayment, nextDueDate } from '../loans/schedule';
import type { RepaymentInput } from '../loans/loan.schemas';
import { insertLedgerEntries } from '../wallets/ledger.repository';
import { lockWalletById, setWalletBalance, type WalletRow } from '../wallets/wallet.repository';

export type RepaymentSource = 'manual' | 'auto_collect';

interface Settlement {
  loan: LoanRow;
  /** From accrueFees, so that fees are up to date before anything is paid. */
  position: LoanPosition;
  wallet: WalletRow;
  amount: number;
  source: RepaymentSource;
  at: Date;
}

const NARRATION: Record<RepaymentSource, string> = {
  manual: 'Repayment',
  auto_collect: 'Auto-collection',
};

/** The one place a loan is paid from a wallet. Both rows must be locked by `trx`, wallet first. */
export async function settleLoan(
  trx: Knex.Transaction,
  { loan, position, wallet, amount, source, at }: Settlement,
): Promise<{ reference: string; instalments: InstalmentPosition[] }> {
  const { schedule: instalments, allocated, allocations } = allocateRepayment(position.instalments, amount, at);
  if (allocated !== amount) {
    throw new Error(`Repayment of ${amount} on loan ${loan.id} exceeds what is owed`);
  }
  const reference = generateReference('RPY');

  await setWalletBalance(wallet.id, roundMoney(wallet.balance - amount), trx);
  await insertLedgerEntries(
    [
      {
        wallet_id: wallet.id,
        direction: 'debit',
        amount,
        category: 'loan_repayment',
        reference,
        narration: `${NARRATION[source]} for loan ${loan.reference}`,
      },
    ],
    trx,
  );
  const [repaymentId] = await trx('repayments').insert({
    reference,
    loan_id: loan.id,
    wallet_id: wallet.id,
    amount,
    source,
    created_at: at,
  });
  await trx('repayment_allocations').insert(
    allocations.map(({ number, lateFee, interest, principal }) => ({
      repayment_id: repaymentId,
      loan_id: loan.id,
      instalment_number: number,
      late_fee: lateFee,
      interest,
      principal,
      created_at: at,
    })),
  );

  // Fees stay out of `amount_paid` and `schedule`: the previous version compares them with
  // `total_repayable`, which has no fees in it.
  const feesPaid = sumMoney(allocations.map((item) => item.lateFee));
  const upcoming = nextDueDate(instalments);
  const status = upcoming === null || loan.status === 'closed' ? 'closed' : isPastDue(upcoming, at) ? 'overdue' : 'active';
  await trx('loans')
    .where({ id: loan.id })
    .update({
      schedule: JSON.stringify(instalments.map(toStoredInstalment)),
      amount_paid: roundMoney(loan.amount_paid + amount - feesPaid),
      next_due_date: status === 'closed' ? null : upcoming,
      status,
      closed_at: upcoming === null ? at : loan.closed_at,
    });

  return { reference, instalments };
}

function toStoredInstalment({
  lateFee: _lateFee,
  lateFeePaid: _lateFeePaid,
  interestPaid: _interestPaid,
  principalPaid: _principalPaid,
  ...stored
}: InstalmentPosition): Instalment {
  return stored;
}

export async function repayLoan(user: AuthenticatedUser, loanId: number, input: RepaymentInput) {
  return withTransaction(async (trx) => {
    const target = await trx<LoanRow>('loans').where({ id: loanId, user_id: user.id }).first('wallet_id');
    if (!target) {
      throw new NotFoundError('Loan');
    }
    // Wallet before loan, the same order as the funding webhook (see withTransaction).
    const wallet = await lockWalletById(target.wallet_id, trx);
    const loan = await trx<LoanRow>('loans').where({ id: loanId }).forUpdate().first();
    if (!wallet || !loan) {
      throw new NotFoundError('Loan');
    }
    const now = clock.now();
    const position = await accrueFees(trx, loan, now);
    const outstanding = outstandingOn(position.instalments);
    if (outstanding <= 0) {
      throw new BusinessRuleError('LOAN_CLOSED', 'This loan is already fully repaid');
    }
    if (input.amount > outstanding) {
      throw new BusinessRuleError('OVERPAYMENT', `You only owe NGN ${outstanding.toFixed(2)} on this loan`);
    }
    if (wallet.balance < input.amount) {
      throw new BusinessRuleError('INSUFFICIENT_FUNDS', 'Your wallet balance is too low for this repayment');
    }

    const { reference } = await settleLoan(trx, { loan, position, wallet, amount: input.amount, source: 'manual', at: now });
    const updated = (await trx<LoanRow>('loans').where({ id: loan.id }).first()) as LoanRow;
    const fees = (await loadFees([loan.id], trx)).get(loan.id);
    return { reference, amount: input.amount, loan: presentLoanDetail(updated, now, fees) };
  });
}
