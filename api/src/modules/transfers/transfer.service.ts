import type { Knex } from 'knex';
import { withTransaction } from '../../db/transaction';
import { BusinessRuleError, NotFoundError } from '../../lib/errors';
import { generateReference } from '../../lib/ids';
import { roundMoney } from '../../lib/money';
import type { AuthenticatedUser } from '../auth/auth.types';
import { insertLedgerEntries } from '../wallets/ledger.repository';
import {
  creditWallet,
  findWalletByAccountNumber,
  lockWalletsById,
  setWalletBalance,
} from '../wallets/wallet.repository';
import { calculateTransferFee } from './fees';
import type { CreateTransferInput } from './transfer.schemas';
import { clock } from '../../lib/clock';

export interface TransferReceipt {
  reference: string;
  amount: number;
  fee: number;
  totalDebited: number;
  recipient: { accountNumber: string };
  narration: string | null;
  balanceAfter: number;
  createdAt: string;
}

/** `onSettled` runs in the same transaction as the money movement, just before it commits. */
export async function createTransfer(
  user: AuthenticatedUser,
  input: CreateTransferInput,
  onSettled?: (trx: Knex.Transaction, receipt: TransferReceipt) => Promise<void>,
): Promise<TransferReceipt> {
  const fee = calculateTransferFee(input.amount);
  const narration = input.narration || null;

  return withTransaction(async (trx) => {
    const recipient = await findWalletByAccountNumber(input.accountNumber, trx);
    const wallets = await lockWalletsById(recipient ? [user.walletId, recipient.id] : [user.walletId], trx);

    const sender = wallets.get(user.walletId);
    if (!sender) {
      throw new NotFoundError('Wallet');
    }
    if (sender.status !== 'active') {
      throw new BusinessRuleError('WALLET_FROZEN', 'Your wallet is not active');
    }

    const receiver = recipient && wallets.get(recipient.id);
    if (!receiver || receiver.status !== 'active') {
      throw new NotFoundError('Recipient account');
    }
    if (receiver.id === sender.id) {
      throw new BusinessRuleError('SELF_TRANSFER', 'You cannot transfer to your own wallet');
    }

    const totalDebit = roundMoney(input.amount + fee);
    if (sender.balance < totalDebit) {
      throw new BusinessRuleError('INSUFFICIENT_FUNDS', 'Your balance is too low for this transfer');
    }

    const reference = generateReference('TRF');
    const createdAt = clock.now();
    const balanceAfter = roundMoney(sender.balance - totalDebit);

    await creditWallet(receiver.id, input.amount, trx);
    await setWalletBalance(sender.id, balanceAfter, trx);

    await insertLedgerEntries(
      [
        {
          wallet_id: sender.id,
          direction: 'debit',
          amount: input.amount,
          category: 'transfer_out',
          reference,
          counterparty_wallet_id: receiver.id,
          narration,
        },
        {
          wallet_id: sender.id,
          direction: 'debit',
          amount: fee,
          category: 'transfer_fee',
          reference,
          counterparty_wallet_id: null,
          narration: 'Transfer fee',
        },
        {
          wallet_id: receiver.id,
          direction: 'credit',
          amount: input.amount,
          category: 'transfer_in',
          reference,
          counterparty_wallet_id: sender.id,
          narration,
        },
      ],
      trx,
    );

    await trx('transfers').insert({
      reference,
      sender_wallet_id: sender.id,
      receiver_wallet_id: receiver.id,
      amount: input.amount,
      fee,
      narration,
      status: 'completed',
      created_at: createdAt,
    });

    const receipt: TransferReceipt = {
      reference,
      amount: input.amount,
      fee,
      totalDebited: totalDebit,
      recipient: { accountNumber: receiver.account_number },
      narration,
      balanceAfter,
      createdAt: createdAt.toISOString(),
    };
    await onSettled?.(trx, receipt);
    return receipt;
  });
}
