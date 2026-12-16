import type { Knex } from 'knex';
import { db } from '../../db/knex';
import { clock } from '../../lib/clock';

export type LedgerCategory =
  | 'funding'
  | 'transfer_in'
  | 'transfer_out'
  | 'transfer_fee'
  | 'loan_disbursement'
  | 'loan_repayment';

export interface LedgerEntryInput {
  wallet_id: number;
  direction: 'credit' | 'debit';
  amount: number;
  category: LedgerCategory;
  reference: string;
  counterparty_wallet_id?: number | null;
  narration?: string | null;
}

export interface LedgerEntryRow extends Required<LedgerEntryInput> {
  id: number;
  created_at: Date;
}

export async function insertLedgerEntries(entries: LedgerEntryInput[], conn: Knex.Transaction): Promise<void> {
  if (entries.length === 0) {
    return;
  }
  const createdAt = clock.now();
  await conn('ledger_entries').insert(entries.map((entry) => ({ ...entry, created_at: createdAt })));
}

export interface LedgerPageQuery {
  walletId: number;
  page: number;
  limit: number;
  sort: 'asc' | 'desc';
}

export interface LedgerPageRow extends LedgerEntryRow {
  counterparty_first_name: string | null;
  counterparty_last_name: string | null;
  counterparty_account_number: string | null;
}

export async function listLedgerEntries({ walletId, page, limit, sort }: LedgerPageQuery) {
  // Pick the page from the index alone, then fetch only those rows. A deep page skips index entries,
  // not full rows.
  const pageIds = db('ledger_entries')
    .where('wallet_id', walletId)
    .orderBy([
      { column: 'created_at', order: sort },
      { column: 'id', order: sort },
    ])
    .limit(limit)
    .offset((page - 1) * limit)
    .select('id')
    .as('page');

  const [rows, count] = await Promise.all([
    db(pageIds)
      .join('ledger_entries as le', 'le.id', 'page.id')
      .leftJoin('wallets as cw', 'cw.id', 'le.counterparty_wallet_id')
      .leftJoin('users as cu', 'cu.id', 'cw.user_id')
      .orderBy([
        { column: 'le.created_at', order: sort },
        { column: 'le.id', order: sort },
      ])
      .select<LedgerPageRow[]>(
        'le.*',
        'cu.first_name as counterparty_first_name',
        'cu.last_name as counterparty_last_name',
        'cw.account_number as counterparty_account_number',
      ),
    db('ledger_entries').where('wallet_id', walletId).count<{ total: number }[]>({ total: '*' }),
  ]);

  return { rows, total: Number(count[0]?.total ?? 0) };
}
