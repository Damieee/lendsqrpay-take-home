import { logger } from '../../lib/logger';

export interface OutgoingMessage {
  userId: number;
  title: string;
  body: string;
}

/** A way to reach a borrower outside the app. Implement this to add a real email or SMS provider. */
export interface NotificationChannel {
  readonly name: string;
  send(message: OutgoingMessage): Promise<void>;
}

class StubChannel implements NotificationChannel {
  constructor(readonly name: string) {}

  async send({ userId, title }: OutgoingMessage): Promise<void> {
    logger.debug({ channel: this.name, userId, title }, 'notification channel is a stub, nothing sent');
  }
}

export const channels: NotificationChannel[] = [new StubChannel('email'), new StubChannel('sms')];
