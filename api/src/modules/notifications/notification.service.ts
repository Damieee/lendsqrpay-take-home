import type { Knex } from 'knex';
import { db } from '../../db/knex';
import { clock } from '../../lib/clock';
import { logger } from '../../lib/logger';
import type { AuthenticatedUser } from '../auth/auth.types';
import { channels } from './channels';

export interface NewNotification {
  userId: number;
  type: string;
  title: string;
  body: string;
  loanId: number | null;
  attemptId: number | null;
}

/** Saved in the transaction that did the work, so the borrower is told exactly what was committed. */
export async function saveNotification(trx: Knex.Transaction, message: NewNotification, at: Date): Promise<void> {
  await trx('notifications').insert({
    user_id: message.userId,
    type: message.type,
    title: message.title,
    body: message.body,
    loan_id: message.loanId,
    attempt_id: message.attemptId,
    created_at: at,
  });
}

/** Called after the commit. A channel being down must never undo or repeat a collection. */
export async function sendToChannels(message: NewNotification): Promise<void> {
  const results = await Promise.allSettled(channels.map((channel) => channel.send(message)));
  results.forEach((result, index) => {
    if (result.status === 'rejected') {
      logger.warn({ err: result.reason, channel: channels[index]?.name }, 'notification channel failed');
    }
  });
}

export async function listNotifications(user: AuthenticatedUser, limit: number) {
  const [rows, unread] = await Promise.all([
    db('notifications').where({ user_id: user.id }).orderBy('id', 'desc').limit(limit),
    db('notifications').where({ user_id: user.id }).whereNull('read_at').count<{ n: number }[]>({ n: '*' }),
  ]);
  return {
    data: rows.map((row) => ({
      id: row.id,
      type: row.type,
      title: row.title,
      body: row.body,
      loanId: row.loan_id,
      readAt: row.read_at,
      createdAt: row.created_at,
    })),
    meta: { unread: Number(unread[0]?.n ?? 0) },
  };
}

export async function markAllRead(user: AuthenticatedUser): Promise<void> {
  await db('notifications').where({ user_id: user.id }).whereNull('read_at').update({ read_at: clock.now() });
}
