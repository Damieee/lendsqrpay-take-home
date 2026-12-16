import type { Knex } from 'knex';
import { db, type Executor } from '../../db/knex';

export interface WalletRow {
  id: number;
  user_id: number;
  account_number: string;
  balance: number;
  currency: string;
  status: 'active' | 'frozen';
  created_at: Date;
  updated_at: Date;
}

export function findWalletById(id: number, conn: Executor = db) {
  return conn<WalletRow>('wallets').where({ id }).first();
}

export function lockWalletById(id: number, conn: Executor) {
  return conn<WalletRow>('wallets').where({ id }).forUpdate().first();
}

/**
 * Locks several wallets in ascending id order. Every code path that needs more than one wallet must
 * come through here, so two transfers in opposite directions queue up instead of deadlocking.
 */
export async function lockWalletsById(ids: number[], conn: Executor): Promise<Map<number, WalletRow>> {
  const rows = await conn<WalletRow>('wallets').whereIn('id', ids).orderBy('id', 'asc').forUpdate();
  return new Map(rows.map((row) => [row.id, row]));
}

export function findWalletByAccountNumber(accountNumber: string, conn: Executor = db) {
  return conn<WalletRow>('wallets').where({ account_number: accountNumber }).first();
}

/** `conn` is required: a balance may only move in the transaction that writes its ledger entry. */
export async function creditWallet(id: number, amount: number, conn: Knex.Transaction): Promise<void> {
  await conn('wallets').where({ id }).increment('balance', amount);
}

export async function setWalletBalance(id: number, balance: number, conn: Knex.Transaction): Promise<void> {
  await conn('wallets').where({ id }).update({ balance });
}

export function findWalletOwner(walletId: number, conn: Executor = db) {
  return conn('wallets as w')
    .join('users as u', 'u.id', 'w.user_id')
    .where('w.id', walletId)
    .first<{ first_name: string; last_name: string; account_number: string } | undefined>(
      'u.first_name',
      'u.last_name',
      'w.account_number',
    );
}
