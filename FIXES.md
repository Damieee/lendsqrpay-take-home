# Fixes

All ten tickets are fixed, plus one hole that had no ticket. They are listed in order of business risk: money leaving or
appearing wrongly, then access and compliance, then failures borrowers can retry, then display.

Each has a commit with the failing test, then a commit with the fix. Counts come from the seed data, our copy of production.

| Order | Ticket | Failing test | Fix | Already wrong in production |
| --- | --- | --- | --- | --- |
| 1 | No ticket: unsigned webhook | `7fbbd3d` | `8063abd` | Unknown, reconcile with the provider |
| 2 | LP-102 double debit | `90a7082`, `03501aa` | `9f82f55`, `74c9217` | 12 borrowers, NGN 1,126,200.00 to refund |
| 3 | LP-101 ledger drift | `559ed58` | `fddf321` | 9 wallets, NGN 18,450.00 |
| 4 | LP-106 cross-account access | `5136583` | `c558281` | Possible disclosure, check access logs |
| 5 | LP-108 two loans | `ae33e27` | `9c69d90` | 4 borrowers, 8 loans |
| 6 | LP-109 Karma | `e4dc141` | `8ca9694` | Loans approved on old results |
| 7 | LP-110 08:00 failures | `ec8633a` | `a8691c4` | None, the failures rolled back |
| 8 | LP-103 schedule totals | `cb5814d` | `37b0fd0` | 1,488 loans, repaired by migration |
| 9 | LP-104 early overdue | `cfe1797` | `23130c0` | Repaired by the overdue job |
| 10 | LP-105 slow history | `e8436ef` | `a753a22` | None |
| 11 | LP-107 stale dashboard | `9f3d743` | `83f7765`, `01b30d9` | None |

No migration changes a customer's balance. Repairs that do are written as SQL for Finance to approve and run.

## No ticket: anyone could credit a wallet

**Cause.** `POST /webhooks/funding` never checked `X-Provider-Signature`. Anyone who knew an account number could add money
to it.
**Fix.** HMAC-SHA512 over the raw bytes, compared in constant time. Hashing the parsed body again is the obvious shortcut,
but `5000.00` becomes `5000` and valid calls fail. In production a missing secret answers 503: the provider retries for 24
hours, so nothing is lost. **Set `PROVIDER_WEBHOOK_SECRET` before deploying.**
**Data.** Match `funding_events` against the provider's statement. Anything they did not send is forged.

## LP-102: debited twice

**Cause.** The key was looked up, the money moved, and only then was the response stored. Requests arriving together all
found nothing. A crash before the store had the same effect, 4xx answers were not stored, and keys never expired.
**Fix.** The key is claimed and committed first, so a repeat gets 409 at once. The response is stored in the transaction
that moves the money, so neither exists without the other.
**Why not a unique index on the existing columns?** Production already holds 12 duplicate keys, so that migration would fail.
The previous version can also still add more during the deploy. A new `claim_key` column carries the constraint instead. A
claim in progress is stored as the 409 it stands for, so the previous version answers it correctly too.
**Dashboard.** It now changes the key after a final answer. Otherwise "insufficient funds" would be replayed for 24 hours,
even after a top-up.
**Data.** `ops/sql/lp-102-find-double-debits.sql` lists each duplicate transfer. Refund amount plus fee with new ledger
entries, and recover from the recipient where possible. Never delete the original rows.

## LP-101: balances higher than the ledger

**Cause.** `creditWallet(receiver.id, amount)` ran without the transaction. When the transfer rolled back, the receiver kept
the money. A common trigger: the API accepts 200 character notes, but the column held 140. Fees were also not rounded before
the debit, so balances could differ from the ledger by a kobo.
**Fix.** Everything runs in one transaction, and the type of `creditWallet` now requires one. Both wallets are locked in id
order: crediting inside the transaction alone would make opposite transfers deadlock. Fees are computed in whole kobo, half
up. The columns are widened, as shortening the limit would break notes that clients may send today.
**Find them.** `ops/sql/lp-101-find-drift.sql`:

```sql
SELECT w.id AS wallet_id, w.user_id, w.account_number, w.balance AS wallet_balance,
       COALESCE(l.ledger_balance, 0) AS ledger_balance,
       w.balance - COALESCE(l.ledger_balance, 0) AS off_by
FROM wallets w
LEFT JOIN (
  SELECT wallet_id, SUM(CASE direction WHEN 'credit' THEN amount ELSE -amount END) AS ledger_balance
  FROM ledger_entries GROUP BY wallet_id
) l ON l.wallet_id = w.id
WHERE w.balance <> COALESCE(l.ledger_balance, 0)
ORDER BY off_by DESC, w.id;
```

| Wallet | 7128 | 4569 | 1864 | 34002 | 14144 | 25506 | 18633 | 37116 | 33630 | Total |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Off by (NGN) | 5,000 | 3,000 | 2,500 | 2,000 | 1,500 | 1,500 | 1,200 | 1,000 | 750 | **18,450.00** |

**Repair.** The ledger is right and the senders were never debited, so lower the balance to the ledger:
`ops/sql/lp-101-repair.sql`, under row locks, after Finance signs off. All nine still hold the extra amount. A wallet that
had spent it would need a write-off entry instead.

## LP-106: history readable across accounts

**Cause.** `walletId` in the query was used without checking the owner. `sort` also went into the SQL as text: the test ran
`sleep()` on the server.
**Fix.** Another wallet answers 403, the same whether or not it exists. `sort` can only be `asc` or `desc`. `walletId` is
still accepted for your own wallet, because the deployed dashboard sends it. Production also refuses to start without
`JWT_SECRET`: the fallback was the word `secret`, which lets anyone sign a token for any wallet.
**Data.** Search access logs for a `walletId` that is not the caller's, and for `sort` values other than asc and desc. If
production ever ran without `JWT_SECRET`, set one now. Existing tokens stop working.

## LP-108: two active loans

**Cause.** The check for an open loan ran before any lock, so two applications both passed it.
**Fix.** The wallet row is locked first and serves as the borrower's lock. A unique index enforces it in the database, in a
`_contract_` migration: the previous version can still create a pair while it is serving, and the index would then fail.
**Data.** `ops/sql/lp-108-find-double-loans.sql`: borrowers 4127, 9154, 16630 and 29871, loans paid out milliseconds apart.
Both loans are real debts, so the migration marks the second as a known exception and changes nothing else. Risk decides:
offer to reverse the second loan without interest if the money is still there, otherwise let both run. These borrowers cannot
borrow again until both are closed.

## LP-109: signup hangs on Karma

**Cause.** The request had no time limit, and results were kept in memory forever. So memory grew, and loans could be approved
on results far older than the one hour allowed.
**Fix.** A 3 second limit on the whole call. The axios `timeout` option is not enough, because it restarts with every byte.
When there is no answer, signup and loans return 503 and nothing is created. The cache is removed, not given an expiry:
signup never asks twice, and a loan must see today's blacklist. Loans now check the phone number too, as signup does.
**Alternative.** Let people sign up during an outage and check them later. That is a product decision: the README says the
check comes first.
**Data.** Check every borrower with an open loan against Karma again, by email and phone, and give the matches to Compliance.

## LP-110: repayments fail around 08:00

**Cause.** A salary credit locked the wallet, then the loan. A repayment locked the loan, then the wallet. MySQL killed one of
them. Two credits to one wallet also deadlocked, through the foreign key check on `funding_events`.
**Fix.** One lock order everywhere: wallet, then loan. Retrying alone is the obvious fix, but it only hides the collisions,
and 08:00 is also when Auto-repay runs. A bounded retry stays as a safety net.
**Data.** None. Failed funding calls were retried by the provider.

## LP-103: instalments do not add up

**Cause.** Every instalment was rounded on its own. NGN 115,000 over 3 months gave 3 x 38,333.33. Such a loan could be paid
exactly as shown and never close.
**Fix.** The last instalment takes the remainder, so the others stay as borrowers have already seen them.
**Data.** 1,488 loans are off by up to 2 kobo. A migration repairs them in small locked batches, and a `_contract_` migration
repeats it for loans the previous version makes during the deploy. Until then they are corrected when read. Closed loans were
paid in full, so only their stored schedule changes.

## LP-104: overdue on the due date

**Cause.** The due date was compared with the database's `NOW()`, so a loan was overdue from 00:00 UTC on the day it was due.
**Fix.** Lagos calendar days from the business clock. Shifting the comparison by one hour would fix the symptom, but leave the
same mistake elsewhere: due dates were counted from the UTC day of disbursement, and rows were stamped with database time, so
`CLOCK_START` rehearsals mixed two clocks.
**Data.** The overdue job now also sets loans back to active if they were marked early. Check for `auto_collect` repayments
taken on a due date and consider an apology: the money was owed, but not yet late.

## LP-105: slow transaction history

**Cause.** There was no index on `wallet_id`, so every page scanned the ledger. Each row then ran its own query for the
counterparty.
**Fix.** An index on `(wallet_id, created_at)`, built online, and a join. A page of 100 rows went from 102 queries to 2. Cursor
paging would suit deep pages better, but mobile v3 needs `page` and `total`, so pages are picked from the index alone.
**Data.** None.

## LP-107: old balance, wrong loan

**Cause.** All loans shared one cache key, and a repayment refreshed nothing.
**Fix.** The key includes the loan id. A repayment updates the loan and refreshes the list, wallet and history. Turning caching
off would hide both, at the cost of a request on every screen. The cache is also cleared at sign-in.
**Data.** None.

## Not fixed, and what I would check next

No ticket is left open. I noticed these and left them alone, as they need a decision or are outside the tickets:

1. **Money for unknown accounts.** The funding webhook answers 200 and only logs it, so the provider never retries. It should
   be kept in a suspense table.
2. **Repayments have no Idempotency-Key.** A borrower who retries a manual repayment after a lost response pays twice, though
   never more than they owe. Mobile v3 cannot send a key yet, so it would have to be optional.
3. **Suspended users** keep access until their token expires, up to 12 hours.
4. **Frozen wallets** can still make manual repayments and be collected from on funding. Auto-repay refuses them.
5. **Signup races** on the same email end in a 500 from the unique index instead of a 409.
6. **`idempotency_keys` grows forever.** Rows older than 24 hours can go, once LP-102 refunds are settled: they are the evidence.
