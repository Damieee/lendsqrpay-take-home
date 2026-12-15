import { z } from 'zod';
import { isValidAmount } from '../../lib/money';

export const fundingWebhookSchema = z.object({
  event: z.literal('collection.successful'),
  data: z.object({
    reference: z.string().min(6).max(80),
    accountNumber: z.string().regex(/^\d{10}$/),
    amount: z.number().refine(isValidAmount),
    currency: z.literal('NGN'),
    sender: z
      .object({ name: z.string().max(120), bank: z.string().max(80) })
      .partial()
      .optional(),
    paidAt: z.string().datetime(),
  }),
});

export type FundingWebhookPayload = z.infer<typeof fundingWebhookSchema>;
