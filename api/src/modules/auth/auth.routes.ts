import { Router } from 'express';
import { rateLimit } from '../../middleware/rate-limit';
import { input, validate } from '../../middleware/validate';
import { loginSchema, signupSchema } from './auth.schemas';
import * as authService from './auth.service';

export const authRouter = Router();

authRouter.post(
  '/signup',
  rateLimit({ name: 'signup', limit: 10, windowSeconds: 3600 }),
  validate('body', signupSchema),
  async (req, res) => {
    const session = await authService.signup(input(req, 'body', signupSchema));
    res.status(201).json({ data: session });
  },
);

authRouter.post(
  '/login',
  rateLimit({ name: 'login', limit: 20, windowSeconds: 900 }),
  validate('body', loginSchema),
  async (req, res) => {
    const session = await authService.login(input(req, 'body', loginSchema));
    res.json({ data: session });
  },
);
