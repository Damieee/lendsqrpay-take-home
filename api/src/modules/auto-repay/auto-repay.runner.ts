import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import type { Knex } from 'knex';
import { config } from '../../config';
import { db } from '../../db/knex';
import { withTransaction } from '../../db/transaction';
import { clock } from '../../lib/clock';
import { forEachLimit } from '../../lib/concurrency';
import { businessDate } from '../../lib/dates';
import { logger } from '../../lib/logger';
import { roundMoney } from '../../lib/money';
import { accrueFees, dueBy } from '../loans/loan.position';
import type { LoanRow } from '../loans/loan.types';
import { saveNotification, sendToChannels, type NewNotification } from '../notifications/notification.service';
import { settleLoan } from '../repayments/repayment.service';
import { lockWalletById } from '../wallets/wallet.repository';
import { describeAttempt } from './auto-repay.messages';
import { lockSettings, scheduleNext, type AttemptResult, type AttemptRow, type SettingsRow } from './auto-repay.repository';

const BATCH = 100;
const MAX_TRIES = 5;
const WORKER = `${hostname().slice(0, 30)}:${process.pid}:${randomUUID().slice(0, 8)}`;

/*
 * Exactly once, in two steps:
 *
 * 1. Claim. One short transaction turns a due slot into an attempt row. UNIQUE (loan_id, scheduled_at)
 *    means a slot becomes one attempt however many workers see it. From here the attempt has started:
 *    switching Auto-repay off no longer stops it, and a crash no longer loses it.
 * 2. Collect. One transaction debits the wallet, writes the ledger, allocates to instalments, finishes
 *    the attempt, notifies the borrower and schedules what comes next. It starts by locking the attempt
 *    and checking that it is still running, so a second run of the same attempt does nothing.
 *
 * The lease only decides when another worker may pick up an abandoned attempt. Correctness does not
 * depend on it: taking over from a worker that was merely slow is harmless because of step 2.
 * It uses the database clock because it measures process health, and because `clock` jumps back when a
 * process restarts with CLOCK_START.
 */
const leaseUntil = () => db.raw('TIMESTAMPADD(SECOND, ?, NOW(3))', [config.autoRepay.leaseSeconds]);

async function claimDue(now: Date): Promise<number[]> {
  const { claimed, alreadyRun } = await withTransaction(async (trx) => {
    const due: SettingsRow[] = await trx('auto_repay_settings')
      .where('next_attempt_at', '<=', now)
      .orderBy('next_attempt_at')
      .limit(BATCH)
      .forUpdate()
      .skipLocked();
    if (due.length === 0) {
      return { claimed: [], alreadyRun: [] };
    }
    const loanIds = due.map((row) => row.loan_id);
    const claim = `${WORKER}:${randomUUID().slice(0, 8)}`;
    await trx('auto_repay_attempts')
      .insert(
        due.map((row) => ({
          loan_id: row.loan_id,
          scheduled_at: row.next_attempt_at,
          state: 'running',
          claimed_by: claim,
          lease_expires_at: leaseUntil(),
          started_at: now,
        })),
      )
      .onConflict(['loan_id', 'scheduled_at'])
      .ignore();
    await trx('auto_repay_settings').whereIn('loan_id', loanIds).update({ next_attempt_at: null });

    const mine: AttemptRow[] = await trx('auto_repay_attempts').whereIn('loan_id', loanIds).where({ claimed_by: claim });
    const started = new Set(mine.map((row) => row.loan_id));
    return { claimed: mine.map((row) => row.id), alreadyRun: due.filter((row) => !started.has(row.loan_id)) };
  });

  // Only when the clock was set back: the slot has an attempt already, so move past it.
  for (const row of alreadyRun) {
    await withTransaction(async (trx) => {
      await trx('loans').where({ id: row.loan_id }).forUpdate().first('id');
      if ((await lockSettings(row.loan_id, trx))?.enabled) {
        await scheduleNext(trx, row.loan_id, later(now, row.next_attempt_at as Date));
      }
    });
  }
  return claimed;
}

/** Takes over attempts whose worker died. */
async function reclaimAbandoned(): Promise<number[]> {
  return withTransaction(async (trx) => {
    const ids: number[] = await trx('auto_repay_attempts')
      .where({ state: 'running' })
      .whereRaw('lease_expires_at < NOW(3)')
      .orderBy('lease_expires_at')
      .limit(BATCH)
      .forUpdate()
      .skipLocked()
      .pluck('id');
    if (ids.length > 0) {
      await trx('auto_repay_attempts')
        .whereIn('id', ids)
        .update({ claimed_by: WORKER, lease_expires_at: leaseUntil(), tries: trx.raw('tries + 1') });
      logger.warn({ attempts: ids.length }, 'taking over abandoned auto-repay attempts');
    }
    return ids;
  });
}

const later = (a: Date, b: Date) => (a > b ? a : b);

interface Outcome {
  attempted: number;
  collected: number;
  result: AttemptResult;
  reason: string | null;
  reference: string | null;
}

/** Step 2. Safe to call any number of times, from any worker, for the same attempt. */
export async function collectAttempt(attemptId: number): Promise<void> {
  const notification = await withTransaction(async (trx) => {
    const target = await trx('auto_repay_attempts as a')
      .join('loans as l', 'l.id', 'a.loan_id')
      .where('a.id', attemptId)
      .first<{ loan_id: number; wallet_id: number }>('a.loan_id', 'l.wallet_id');

    const wallet = await lockWalletById(target.wallet_id, trx);
    const loan = (await trx<LoanRow>('loans').where({ id: target.loan_id }).forUpdate().first()) as LoanRow;
    const settings = await lockSettings(loan.id, trx);
    const attempt: AttemptRow = await trx('auto_repay_attempts').where({ id: attemptId }).forUpdate().first();
    if (attempt.state !== 'running' || !wallet) {
      return null;
    }

    // One instant for the whole attempt. A run that crosses midnight in Lagos belongs to the day on
    // which it collects: it includes that day's fee, and its next slot is counted from there.
    const now = later(clock.now(), attempt.scheduled_at);
    const collect = async (): Promise<Outcome> => {
      if (attempt.tries > MAX_TRIES) {
        return { attempted: 0, collected: 0, result: 'failed', reason: 'We could not complete this attempt', reference: null };
      }
      const position = await accrueFees(trx, loan, now);
      const attempted = dueBy(position.instalments, businessDate(now));
      const base = { attempted, collected: 0, reference: null };
      if (attempted === 0) {
        return { ...base, result: 'nothing_collected', reason: 'Nothing was due, it had already been paid' };
      }
      if (wallet.status !== 'active') {
        return { ...base, result: 'failed', reason: 'Your wallet is frozen' };
      }
      const collected = roundMoney(Math.min(wallet.balance, attempted));
      if (collected <= 0) {
        return { ...base, result: 'nothing_collected', reason: 'Your wallet was empty' };
      }
      const { reference } = await settleLoan(trx, { loan, position, wallet, amount: collected, source: 'auto_repay', at: now });
      return collected === attempted
        ? { attempted, collected, result: 'collected', reason: null, reference }
        : { attempted, collected, result: 'partial', reason: 'Your wallet held less than the amount due', reference };
    };

    const outcome = await collect();
    const next = settings?.enabled ? await scheduleNext(trx, loan.id, now) : null;
    await finish(trx, attempt.id, outcome, now);
    const message: NewNotification = {
      userId: loan.user_id,
      loanId: loan.id,
      attemptId: attempt.id,
      ...describeAttempt(outcome, loan.reference, next),
    };
    await saveNotification(trx, message, now);
    return message;
  });

  if (notification) {
    await sendToChannels(notification);
  }
}

async function finish(trx: Knex.Transaction, id: number, outcome: Outcome, now: Date): Promise<void> {
  await trx('auto_repay_attempts').where({ id }).update({
    state: 'finished',
    amount_attempted: outcome.attempted,
    amount_collected: outcome.collected,
    result: outcome.result,
    reason: outcome.reason,
    repayment_reference: outcome.reference,
    finished_at: now,
  });
}

/** Runs everything that is due and returns how many attempts this worker handled. */
export async function runDueAttempts(shouldStop: () => boolean = () => false): Promise<number> {
  if (!config.autoRepay.enabled) {
    return 0;
  }
  let handled = 0;
  while (!shouldStop()) {
    const ids = [...(await reclaimAbandoned()), ...(await claimDue(clock.now()))];
    if (ids.length === 0) {
      break;
    }
    await forEachLimit(ids, config.autoRepay.concurrency, async (id) => {
      try {
        await collectAttempt(id);
        handled += 1;
      } catch (error) {
        // Rolled back. The attempt stays `running` and is taken up again when its lease ends.
        logger.error({ err: error, attemptId: id }, 'auto-repay attempt failed, it will be retried');
      }
    });
  }
  return handled;
}
