import { Router } from 'express';
import { input, validate } from '../../middleware/validate';
import { fundingWebhookSchema } from './funding.schemas';
import { processFundingEvent } from './funding.service';

export const webhookRouter = Router();

webhookRouter.post('/funding', validate('body', fundingWebhookSchema), async (req, res) => {
  const outcome = await processFundingEvent(input(req, 'body', fundingWebhookSchema));
  res.status(200).json({ received: true, outcome });
});
