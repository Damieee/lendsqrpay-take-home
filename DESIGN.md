# Design

## Late fees

**The problem.** Principal and interest live in a JSON column that the current API reads and rewrites. Fees must be added
while that version still serves traffic, and a repayment through either must show correctly in the other.

| Option | For | Against |
| --- | --- | --- |
| A. Fee fields inside the JSON | Smallest change | No record of which day or rule made a fee. Nothing stops a double charge |
| B. An instalments table, written alongside the JSON | Clean, easy to query | Two copies of every balance. The old version updates only one, so it needs triggers or reconciling |
| **C. JSON stays the only record of principal and interest; fees get their own tables** | **Nothing to keep in sync** | See below |

**Chosen: C.** `late_fee_accruals` has one row per instalment per Lagos day, unique on those two, so a day cannot be charged
twice. `repayment_allocations` records how each repayment was split. `amountPaid` in the JSON leaves fees out and covers
interest before principal, so both shares follow from it. A repayment through the old version is therefore right in the new
one with no extra work. Anything that takes money first adds the fees due by now, so no payment depends on when the job ran.

**Given up.** Instalments still cannot be queried easily in SQL, and fee totals are summed on read (six instalments at most).
The old version cannot show or collect fees. If it closes a loan with fees unpaid, the new version shows them as overdue.

**Deploy order**
1. Set `PROVIDER_WEBHOOK_SECRET` and `JWT_SECRET`.
2. Expand: `npm run migrate:prod`. It skips `_contract_` files. The old version keeps serving. From here its containers must
   not restart with their built-in migrate step: Knex stops when the database has migrations it does not know.
3. Roll out the new API, then the new workers. The first `accrue-late-fees` run is the backfill (177,661 rows in 3 s here).
   It can be stopped and repeated.
4. Contract, once no old instance is left: `npm run migrate:contract:prod`. It adds the one-open-loan index and repairs
   schedules the old version wrote meanwhile.
5. Set `AUTO_REPAY_ENABLED=true`.

Rolling back the code is safe at any point before step 4.

**Auditing a fee.** Each row in `late_fee_accruals` holds the loan, the instalment, the Lagos day, the unpaid principal that
day, the rate, the cap, the amount and the name of the rule (`late-fee-v1`). Finance can work it out again by hand:
`unpaid_principal x daily_rate`, half up, unless the cap was reached. Rows are never changed. A new rate gets a new rule name,
so old fees keep their explanation. `repayment_allocations` links each fee paid to its repayment, and the repayment's reference
leads to the ledger.

## Auto-repay

**Exactly once, in two steps**

1. **Claim.** A worker turns a due slot into an attempt and commits. `UNIQUE (loan_id, scheduled_at)` and `SKIP LOCKED` give
   each slot to one worker. The attempt has now started: switching off no longer cancels it, and a crash does not lose it.
2. **Collect.** One transaction debits the wallet, writes the ledger, allocates, finishes the attempt, notifies and schedules
   the next. It first locks the attempt and stops unless it is still running.

A crash in step 2 rolls everything back. When the 20 second lease ends, another worker repeats it. The lease only decides
*when*: a takeover from a worker that was merely slow finds the attempt finished and does nothing.

**Manual repayment at the same time.** Both lock the wallet, then the loan, so they run one after the other. If the manual one
is first, the attempt asks only for what is left. If it was waiting while the attempt collected, it gets
`409 ALREADY_COLLECTED`. Otherwise it would pay the next instalment, and the borrower would be charged twice.

**Decisions on what the brief leaves open**
- One attempt per loan covers everything due, oldest first. The 14:00 and 20:00 retries are for the due date only.
- After an outage there is one late attempt, not one for each missed slot.
- An attempt uses one instant throughout. If it runs past midnight, it includes the new day's fee and plans from the new day.
- A frozen wallet is not debited. After five tries an attempt is `failed`, and the next slot runs as normal.
- Attempts still running are not in the list, as they have no result. `GET /loans/:id/auto-repay` reports them.

**Result.** 20,000 instalments in 21.5 s with 2 workers, 27.0 s with one killed mid-run. See [docs/load-test.md](docs/load-test.md).

**Before all 40,000 borrowers.** I would add an automatic stop. After each run, compare attempts, repayments and ledger
entries, and pause Auto-repay if they differ by a kobo. Then release to 1%, 10% and everyone. Today the only stop is a person
changing the flag, and at this speed a mistake reaches everyone in under a minute.
