import { withTransaction } from '../../db/transaction';
import { clock } from '../../lib/clock';
import { businessDate, isPastDue } from '../../lib/dates';
import { logger } from '../../lib/logger';
import { roundMoney } from '../../lib/money';
import { accrueFees, outstandingOn } from '../loans/loan.position';
import type { LoanRow } from '../loans/loan.types';
import { settleLoan } from '../repayments/repayment.service';
import { insertLedgerEntries } from '../wallets/ledger.repository';
import { creditWallet, findWalletByAccountNumber, lockWalletById } from '../wallets/wallet.repository';
import type { FundingWebhookPayload } from './funding.schemas';

const PROVIDER = 'collections';

export type FundingOutcome = 'credited' | 'credited_and_collected' | 'duplicate' | 'unknown_account';

export async function processFundingEvent(payload: FundingWebhookPayload): Promise<FundingOutcome> {
  const { data } = payload;

  return withTransaction(async (trx) => {
    const wallet = await findWalletByAccountNumber(data.accountNumber, trx);
    if (!wallet) {
      logger.warn({ reference: data.reference }, 'funding event for unknown account');
      return 'unknown_account';
    }
    // Lock the wallet before inserting the event. The insert's foreign key check would otherwise take a
    // shared lock first, and two credits to one wallet would each wait for the other to let go of it.
    await lockWalletById(wallet.id, trx);

    const inserted = await trx('funding_events')
      .insert({
        provider: PROVIDER,
        provider_reference: data.reference,
        wallet_id: wallet.id,
        amount: data.amount,
        payload: JSON.stringify(payload),
        received_at: clock.now(),
      })
      .onConflict(['provider', 'provider_reference'])
      .ignore();

    if (!inserted[0]) {
      return 'duplicate';
    }

    await creditWallet(wallet.id, data.amount, trx);
    await insertLedgerEntries(
      [
        {
          wallet_id: wallet.id,
          direction: 'credit',
          amount: data.amount,
          category: 'funding',
          reference: data.reference,
          narration: data.sender?.name ? `Funding from ${data.sender.name}` : 'Wallet funding',
        },
      ],
      trx,
    );

    const now = clock.now();
    const overdueLoan = await trx<LoanRow>('loans')
      .where({ wallet_id: wallet.id })
      .whereIn('status', ['active', 'overdue'])
      .where('next_due_date', '<', businessDate(now))
      .orderBy('next_due_date', 'asc')
      .forUpdate()
      .first();
    if (!overdueLoan) {
      return 'credited';
    }

    const funded = await lockWalletById(wallet.id, trx);
    const position = await accrueFees(trx, overdueLoan, now);
    const arrears = outstandingOn(position.instalments.filter((item) => isPastDue(item.dueDate, now)));
    const collectable = roundMoney(Math.min(funded?.balance ?? 0, arrears));
    if (!funded || collectable <= 0) {
      return 'credited';
    }

    await settleLoan(trx, { loan: overdueLoan, position, wallet: funded, amount: collectable, source: 'auto_collect', at: now });
    logger.info({ loanId: overdueLoan.id, amount: collectable }, 'arrears collected from funding');
    return 'credited_and_collected';
  });
}
