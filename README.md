# LendsqrPay

LendsqrPay is a wallet and consumer loan service. Borrowers hold an NGN wallet, send money to other LendsqrPay accounts, take short loans that are paid straight into the wallet, and repay them from the wallet balance.

> **Take-home submission.** What was wrong and how it was fixed: [FIXES.md](FIXES.md). Late fees and Auto-repay:
> [DESIGN.md](DESIGN.md). Load test: [docs/load-test.md](docs/load-test.md). Requests to try:
> [Postman collection](docs/postman/lendsqrpay.postman_collection.json). The
> [database design](#database-design) and [design decisions](#design-decisions) are below.

**Live app:** https://dare-lendsqrpay.vercel.app, with the [accounts below](#quick-start). API:
https://dare-lendsqrpay-api.up.railway.app. See [Deployment](#deployment).

![Auto-repay after collecting an instalment](docs/screenshots/auto-repay-collected.png)

This repository holds the whole product:

| Path | What it is |
| --- | --- |
| `api/` | REST API and background worker. Node.js 22, TypeScript, Express 5, Knex, MySQL 8, Redis |
| `web/` | Borrower dashboard. Next.js 16 (App Router), React 19, TanStack Query, Tailwind CSS 4, shadcn/ui |
| `tools/adjutor-mock/` | Local stand-in for the Adjutor Karma blacklist API |
| `infra/` | Local infrastructure config |

## Quick start

You need Docker with Compose v2.

```bash
make up      # builds and starts mysql, redis, adjutor-mock, api, worker, web
make seed    # loads the sample dataset (about 10 seconds)
```

Then open http://localhost:3000 and sign in.

| Account | Email | Password |
| --- | --- | --- |
| Demo borrower | `demo@lendsqrpay.test` | `Password123!` |
| Second borrower | `tunde@lendsqrpay.test` | `Password123!` |

Every seeded user has the same password. Re-running `make seed` resets the data.

### Trying Auto-repay

It is off by default. With Docker, start it with `AUTO_REPAY_ENABLED=true make up`.

To see an attempt without waiting for the due date, run the API and the worker without Docker and start both shortly before
08:00 Lagos on a due date:

```bash
export AUTO_REPAY_ENABLED=true CLOCK_START=2026-12-28T07:59:00+01:00   # use a due date from your own seed
```

Sign in, open the active loan, turn Auto-repay on and leave the page open. It updates by itself at 08:00.

### Without Docker

```bash
cd api
cp .env.example .env          # point DB_* and REDIS_URL at your own MySQL 8 and Redis
npm ci
npm run migrate
npm run seed
npm run dev                   # http://localhost:4000
npm run dev:worker            # in another terminal

node ../tools/adjutor-mock/server.mjs   # http://localhost:4010

cd ../web
cp .env.example .env.local
npm ci
npm run dev                   # http://localhost:3000
```

## Tests

```bash
make test
```

| Where | What it covers |
| --- | --- |
| `api/tests/integration/lp-1xx-*.test.ts` | One file per ticket |
| `api/tests/integration/late-fees.test.ts` | Accrual twice in one day, backfill, allocation, repayments through the previous version |
| `api/tests/integration/auto-repay.test.ts` | Contract, two workers racing, crash between debit and allocation, manual repayment during an attempt, midnight in Lagos |
| `api/tests/integration/migrations.test.ts` | The whole rollout on data shaped like production. Skipped if the database user may not create databases |
| `web/tests` | Auto-repay toggle and timeline, transfer form, loan cache |

`npm run load:auto-repay` in `api/` runs the load test. Add `-- --kill` to crash a worker on the way.

or, from each package, `npm test`. API tests run against a real MySQL database named `lendsqrpay_test`, which the test setup migrates automatically. The web package uses Vitest with Testing Library.

## Sample data

The seed script (`api/src/db/seeds`) builds a deterministic snapshot shaped like production:

- 40,000 users, each with one wallet
- 50,000 ledger entries across funding, transfers, fees, disbursements and repayments
- about 6,900 loans: 3,000 overdue, 2,400 active, 1,500 closed

Production holds roughly 50 million ledger rows, so local timings are much smaller than what borrowers see. Use `EXPLAIN` and query counts as well as wall-clock time when you look at performance.

## Architecture

### API

```
api/src
├── app.ts                  Express app: middleware, routers, error handling
├── server.ts               HTTP entry point with graceful shutdown
├── worker.ts               Background worker: overdue sweep, late fees, Auto-repay
├── config/                 Environment parsing with zod
├── db/                     Knex and Redis clients, migrations, seed
├── integrations/adjutor/   Karma blacklist client
├── jobs/                   Work run by the worker
├── lib/                    Money, dates, ids, errors, logger
├── middleware/             Auth, validation, rate limiting, request context
└── modules/
    ├── auth/               Signup, login, JWT
    ├── wallets/            Wallet summary, ledger, transaction history
    ├── transfers/          Wallet to wallet transfers and fees
    ├── idempotency/        Stored responses for retried requests
    ├── loans/              Applications, schedules, loan views
    ├── repayments/         Manual repayments, and the one function that pays a loan from a wallet
    ├── late-fees/          The late fee rule
    ├── auto-repay/         Slots, claiming and collecting attempts, API
    ├── notifications/      In-app notifications, and the interface for email and SMS
    ├── webhooks/           Funding notifications from the collections provider
    └── health/             Liveness and readiness
```

Money is stored as `DECIMAL(18,2)` naira. `ledger_entries` is the record of every movement of money; each wallet's balance should always equal the sum of its ledger entries. A loan's repayment schedule lives in the `loans.schedule` JSON column, which records principal and interest. Late fees live in their own tables.

### Database design

```mermaid
erDiagram
  users ||--|| wallets : owns
  users ||--o{ loans : takes
  users ||--o{ notifications : receives
  users ||--o{ idempotency_keys : sends
  wallets ||--o{ ledger_entries : "balance is the sum of"
  wallets ||--o{ transfers : "sends or receives"
  wallets ||--o{ funding_events : "funded by"
  loans ||--o{ repayments : "paid by"
  loans ||--o{ late_fee_accruals : "charged per instalment per day"
  repayments ||--|{ repayment_allocations : "split into"
  loans ||--o| auto_repay_settings : has
  auto_repay_settings ||--o{ auto_repay_attempts : runs
  auto_repay_attempts ||--o| notifications : reports

  loans {
    bigint id PK
    json schedule "principal and interest per instalment"
    decimal amount_paid "excludes late fees"
    date next_due_date
    bigint open_loan_user_id UK "contract step, one open loan"
  }
  idempotency_keys {
    bigint user_id UK
    string claim_key UK "NULL on rows from the old version"
    enum state "processing or completed"
    string claim_token "stops a request that lost its claim"
  }
  late_fee_accruals {
    bigint loan_id UK
    int instalment_number UK
    date fee_date UK "Lagos day"
    decimal unpaid_principal
    decimal daily_rate
    decimal cap
    decimal amount
    string rule
  }
  repayment_allocations {
    bigint repayment_id UK
    int instalment_number UK
    decimal late_fee
    decimal interest
    decimal principal
  }
  auto_repay_settings {
    bigint loan_id PK
    bool enabled
    timestamp next_attempt_at "NULL while an attempt runs"
  }
  auto_repay_attempts {
    bigint loan_id UK
    timestamp scheduled_at UK "the slot"
    enum state "running or finished"
    timestamp lease_expires_at
    enum result
  }
```

### Design decisions

- **The database prevents the worst mistakes, not only the code.** A fee day, an Auto-repay slot, an Idempotency-Key and an
  open loan are each protected by a unique index.
- **One lock order** for everything that moves money: wallets by id, loan, Auto-repay settings, attempt. It is written down in
  `api/src/db/transaction.ts`, where every such transaction starts.
- **One function pays a loan** (`settleLoan`). Manual repayments, collection on funding and Auto-repay all use it, so fees,
  allocation and the ledger cannot differ between them.
- **What a borrower sees is worked out as of now.** A new day's late fee shows from 00:00 Lagos even if the job has not run,
  and is the same amount the job then stores.
- **When a check cannot be made, the answer is no.** Karma unreachable means no signup and no loan. No webhook secret in
  production means no funding calls.
- **Leases use the database clock**, the one exception to the time rule below. They measure whether a process is alive, and
  the business clock jumps back when a process restarts with `CLOCK_START`.
- **Collection on funding is unchanged.** Overdue amounts are still collected when a wallet is funded, whether or not
  Auto-repay is on.

### Web

The dashboard follows atomic design:

```
web/components
├── atoms/       shadcn/ui primitives and the smallest pieces (Button, Input, Money, Logo)
├── molecules/   small compositions (FormField, StatTile, TransactionItem, NavLink)
├── organisms/   feature blocks (TransferForm, TransactionsList, RepaymentSchedule, Sidebar)
└── templates/   page layouts (AuthTemplate, DashboardTemplate)
```

Pages under `web/app` compose templates and organisms. Data fetching lives in `web/hooks`. `components.json` points shadcn's `ui` alias at `components/atoms`, so `npx shadcn add <component>` drops new primitives in the right place.

The browser never sees the JWT. `app/api/session` exchanges credentials for an httpOnly cookie, and `app/api/backend/[...path]` forwards requests to the API with the token attached. `proxy.ts` redirects signed-out visitors to `/login`.

## Conventions and contracts

These are rules the rest of the business relies on. Changes must keep them true.

**Time.** Business logic reads the time from `src/lib/clock.ts`, never from `new Date()` or the database's `NOW()`. Setting `CLOCK_START` (an ISO timestamp) starts the API, worker and jobs at that instant, and time moves forward from there; staging uses this to rehearse month-end and due dates. Business days are Africa/Lagos calendar days.

**Money.** Amounts at the API boundary are NGN with at most 2 decimal places. Any amount we compute (fees, interest, instalments, splits) rounds half up to the nearest kobo. For every wallet, the balance equals the sum of its ledger entries at all times.

**Idempotency.** `POST /wallet/transfers` takes an `Idempotency-Key` header. For 24 hours, a request with the same key and the same body gets the same status and body as the first response, including 4xx errors. The same key with a different body gets `422 IDEMPOTENCY_KEY_REUSED`. While the first request is still being processed, a repeat gets `409 IDEMPOTENCY_REQUEST_IN_PROGRESS`. 5xx responses are not stored.

**Mobile compatibility.** Version 3 of the mobile app is in the stores and cannot be updated for six weeks. It calls `GET /wallet/transactions?page=&limit=` and reads `data[]` and `meta { page, limit, total, pages }`. That request and response shape must keep working.

**Compliance.** We must never lend to an identity that Karma blacklists. A Karma result older than one hour must not be used for a lending decision. Signup must respond within 5 seconds.

**Funding webhook.** The collections provider signs every call with `X-Provider-Signature: sha512=<hex>`, an HMAC-SHA512 of the raw request body keyed with `PROVIDER_WEBHOOK_SECRET`. It retries any non-2xx response for up to 24 hours.

**Migrations.** Migrations run against live production data during deploys, while the previous version of the API is still serving traffic. Migrations that may only run once the previous version is fully drained go in files whose name contains `_contract_`; the pipeline runs those in a separate, later step. `npm run migrate` leaves them out and says which ones it held back; `npm run migrate:contract` runs them.

**Jobs.** `npm run job -- <name>` runs a background job once, for example `npm run job -- mark-overdue`, `accrue-late-fees` or `auto-repay`. The worker runs the same jobs on a schedule.

## API reference

All endpoints except `/auth/*`, `/health/*` and `/webhooks/*` need `Authorization: Bearer <token>`. Errors look like `{ "error": { "code", "message", "details?", "requestId" } }`.

| Method | Path | Notes |
| --- | --- | --- |
| `POST` | `/auth/signup` | Creates a user and wallet after a Karma blacklist check |
| `POST` | `/auth/login` | Returns a JWT and the user |
| `GET` | `/wallet` | Balance and account details |
| `GET` | `/wallet/transactions` | `page`, `limit`, `sort` query params |
| `POST` | `/wallet/transfers` | Requires an `Idempotency-Key` header |
| `GET` | `/loans` | The borrower's loans |
| `POST` | `/loans` | `{ principal, tenureMonths }`; disburses into the wallet |
| `GET` | `/loans/:id` | Loan with its repayment schedule |
| `POST` | `/loans/:id/repayments` | `{ amount }`; debits the wallet |
| `GET` | `/loans/:id/auto-repay` | Current setting, next attempt, what the first attempt would be, and whether one is running |
| `PUT` | `/loans/:id/auto-repay` | `{ enabled }`; returns `enabled` and `nextAttempt`, which is `{ at, amount }` or null |
| `GET` | `/loans/:id/auto-repay/attempts` | Finished attempts, newest first |
| `GET` | `/notifications` | In-app notifications, newest first |
| `POST` | `/notifications/read` | Marks all as read |
| `POST` | `/webhooks/funding` | Called by the collections provider when a wallet is funded; must be signed |
| `GET` | `/health/live`, `/health/ready` | Probes |

The Auto-repay and notification endpoints answer `404 FEATURE_DISABLED` unless `AUTO_REPAY_ENABLED=true`.

Error codes added to existing endpoints: `409 IDEMPOTENCY_REQUEST_IN_PROGRESS` on transfers, `409 ALREADY_COLLECTED` on
repayments, `503 IDENTITY_CHECK_UNAVAILABLE` on signup and loans, and `401` on unsigned webhooks.

## Deployment

| Part | Where | Instances |
| --- | --- | --- |
| Dashboard (`web/`) | Vercel, Frankfurt | Serverless |
| API | Railway, Amsterdam, behind its load balancer | 2 |
| Worker | Railway, the same image started with `node dist/worker.js` | 2 |
| MySQL 8.4, Redis 7, Karma mock | Railway, private network only | 1 each |

- **Order of a deploy:** the API's pre-deploy step runs `node dist/db/migrate.js latest` once, then the two new instances must
  pass `/health/ready` before they take traffic. Contract migrations are run by hand after the old version has drained.
- **Database connections use TLS.** Production refuses to send the password without it, so `DB_SSL_CA` pins the server's
  certificate authority.
- **The business clock is real time.** `CLOCK_START` is not set, so Auto-repay collects at 08:00, 14:00 and 20:00 Lagos.
- **Checked on the live system:** 1,000 instalments made due at once became exactly 1,000 attempts, 500 on each worker, in
  2.5 seconds. Wallets fell by exactly what the repayments recorded. Twenty simultaneous transfers with one key moved the money
  once. The sample data was reset afterwards.
- **What a demo leaves out:** MySQL and Redis have one instance each, with no replica or tested backup.

## Configuration added

| Variable | Default | Notes |
| --- | --- | --- |
| `AUTO_REPAY_ENABLED` | off | Set to exactly `true`, for the API and the worker |
| `JWT_SECRET` | none | Production refuses to start without it |
| `PROVIDER_WEBHOOK_SECRET` | none | Production rejects funding calls without it. Elsewhere unsigned calls are accepted with a warning |
| `WEB_APP_URL` | none | The dashboard's address, shown when someone opens the API's root address |
| `DB_SSL_CA` | none | PEM of the database's certificate authority. Setting it turns TLS on, which production needs |
| `ADJUTOR_TIMEOUT_MS` | 3000 | Limit for a Karma lookup, 4000 at most |
| `LATE_FEE_DAILY_RATE`, `LATE_FEE_CAP_RATE` | 0.005, 0.2 | Give the rule a new name in `late-fee.rules.ts` when changing these |
| `AUTO_REPAY_CONCURRENCY`, `AUTO_REPAY_POLL_INTERVAL_MS`, `AUTO_REPAY_LEASE_SECONDS` | 10, 1000, 20 | Per worker |

## Local services

| Service | Port | Notes |
| --- | --- | --- |
| web | 3000 | Next.js dev server |
| api | 4000 | Reloads on change |
| adjutor-mock | 4010 | `POST /__control/latency {"ms": 2000}` changes response time, `POST /__control/mode {"mode": "ok" \| "error" \| "hang"}` simulates outages, `POST /__control/blacklist {"identity": "..."}` blacklists someone. `fraud@example.ng` and `08099999999` start blacklisted |
| mysql | 3306 | user `lendsqrpay` / `lendsqrpay`, root `root` |
| redis | 6378 | |
