import { randomBytes, randomInt } from 'node:crypto';

export function generateReference(prefix: string): string {
  const timestamp = Date.now().toString(36).toUpperCase();
  const entropy = randomBytes(6).toString('hex').toUpperCase();
  return `${prefix}-${timestamp}-${entropy}`;
}

export function generateAccountNumber(): string {
  return `9${randomInt(0, 1_000_000_000).toString().padStart(9, '0')}`;
}
