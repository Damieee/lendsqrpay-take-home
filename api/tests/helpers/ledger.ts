import { readFileSync } from 'node:fs';
import path from 'node:path';
import { db } from '../../src/db/knex';
import { createUserWithWallet } from './factories';

/** A borrower whose opening balance is backed by a funding entry, as in production. */
export async function createFundedUser(balance: number) {
  const borrower = await createUserWithWallet(balance);
  if (balance > 0) {
    await db('ledger_entries').insert({
      wallet_id: borrower.user.walletId,
      direction: 'credit',
      amount: balance,
      category: 'funding',
      reference: `OPEN-${borrower.user.walletId}`,
    });
  }
  return borrower;
}

/** Runs a script from ops/sql, the same file Finance would run. */
export async function runOpsQuery<T>(file: string): Promise<T[]> {
  const sql = readFileSync(path.resolve(__dirname, '../../../ops/sql', file), 'utf8');
  const [rows] = await db.raw(sql);
  return rows as T[];
}

/** Wallets whose balance is not the sum of their ledger entries. Must always be empty. */
export async function unbalancedWallets(): Promise<{ id: number; balance: number; ledger: number }[]> {
  const [rows] = await db.raw(`
    SELECT w.id, w.balance, COALESCE(SUM(IF(le.direction = 'credit', le.amount, -le.amount)), 0) AS ledger
    FROM wallets w LEFT JOIN ledger_entries le ON le.wallet_id = w.id
    GROUP BY w.id, w.balance
    HAVING w.balance <> ledger`);
  return rows;
}
