import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { config } from '../../config';
import { AppError } from '../../lib/errors';
import { requireUser } from '../../middleware/authenticate';
import { input, validate } from '../../middleware/validate';
import { loanIdParamsSchema } from '../loans/loan.schemas';
import { getAutoRepay, listAttempts, setAutoRepay } from './auto-repay.service';

const toggleSchema = z.object({ enabled: z.boolean() });

export function requireAutoRepay(_req: Request, _res: Response, next: NextFunction): void {
  next(config.autoRepay.enabled ? undefined : new AppError(404, 'FEATURE_DISABLED', 'Auto-repay is not available'));
}

/** Mounted under /loans, behind authentication. */
export const autoRepayRouter = Router();

autoRepayRouter.use('/:id/auto-repay', requireAutoRepay);

autoRepayRouter.get('/:id/auto-repay', validate('params', loanIdParamsSchema), async (req, res) => {
  res.json({ data: await getAutoRepay(requireUser(req), input(req, 'params', loanIdParamsSchema).id) });
});

autoRepayRouter.put(
  '/:id/auto-repay',
  validate('params', loanIdParamsSchema),
  validate('body', toggleSchema),
  async (req, res) => {
    const { id } = input(req, 'params', loanIdParamsSchema);
    res.json({ data: await setAutoRepay(requireUser(req), id, input(req, 'body', toggleSchema).enabled) });
  },
);

autoRepayRouter.get('/:id/auto-repay/attempts', validate('params', loanIdParamsSchema), async (req, res) => {
  res.json({ data: await listAttempts(requireUser(req), input(req, 'params', loanIdParamsSchema).id) });
});
