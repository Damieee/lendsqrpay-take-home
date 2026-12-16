# Auto-repay load test

Script: [`api/scripts/load-auto-repay.ts`](../api/scripts/load-auto-repay.ts). It creates its own database, seeds
20,000 borrowers with an instalment due today (70% can pay in full, 20% in part, 10% have an empty wallet), starts real
worker processes at 07:59:54 Lagos through `CLOCK_START`, waits for the run to end, then audits the money.
The database user must be allowed to create and drop the `lendsqrpay_load` database.

```bash
cd api
npm run load:auto-repay             # 2 workers
npm run load:auto-repay -- --kill   # and SIGKILL one of them mid-run
```

Measured on 16 December 2026: Apple M2 Pro laptop, 16 GB, Node 26.10, MySQL 8.4 in a 2 CPU / 2 GB virtual machine.

| Run | Attempts | Time | Rate | Limit |
| --- | --- | --- | --- | --- |
| 2 workers | 20,000 | **21.5 s** | 930/s | 900 s |
| 2 workers, one killed at 6,156 attempts and replaced | 20,000 | **27.0 s** | 740/s | 900 s |

Checked after both runs, all exact:

- 20,000 attempts finished, 20,000 attempts in total, 20,000 notifications
- no loan debited more than once
- NGN 163,000,000 expected = collected = allocated to instalments = added to `loans.amount_paid`
- every wallet equals the sum of its ledger entries

In the second run the killed worker left 91 attempts claimed but not collected. The other workers took them over when the
20 second lease ended, which is where most of the extra time went.
