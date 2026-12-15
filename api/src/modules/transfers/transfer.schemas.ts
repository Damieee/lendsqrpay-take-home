import { z } from 'zod';
import { isValidAmount } from '../../lib/money';

export const createTransferSchema = z.object({
  accountNumber: z.string().regex(/^\d{10}$/, 'Account number must be 10 digits'),
  amount: z
    .number()
    .refine(isValidAmount, 'Amount must be a positive value with at most 2 decimal places')
    .refine((value) => value >= 100, 'Minimum transfer is NGN 100.00')
    .refine((value) => value <= 5_000_000, 'Maximum transfer is NGN 5,000,000.00'),
  narration: z.string().trim().max(200).optional(),
});

export const idempotencyKeySchema = z
  .string()
  .trim()
  .min(8)
  .max(100)
  .regex(/^[\w-]+$/, 'Idempotency-Key may only contain letters, digits, underscores and hyphens');

export type CreateTransferInput = z.infer<typeof createTransferSchema>;
