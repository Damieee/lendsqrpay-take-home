import { Router } from 'express';
import { authenticate, requireUser } from '../../middleware/authenticate';
import { input, validate } from '../../middleware/validate';
import { transferRouter } from '../transfers/transfer.routes';
import * as walletService from './wallet.service';
import { transactionsQuerySchema } from './wallet.schemas';

export const walletRouter = Router();

walletRouter.use(authenticate);

walletRouter.get('/', async (req, res) => {
  res.json({ data: await walletService.getWalletSummary(requireUser(req)) });
});

walletRouter.get('/transactions', validate('query', transactionsQuerySchema), async (req, res) => {
  const result = await walletService.getWalletTransactions(
    requireUser(req),
    input(req, 'query', transactionsQuerySchema),
  );
  res.json({ data: result.items, meta: result.pagination });
});

walletRouter.use('/transfers', transferRouter);
