import type { NextFunction, Request, Response } from 'express';
import type { ZodType, z } from 'zod';
import { ValidationError } from '../lib/errors';

type Source = 'body' | 'query' | 'params';

export function validate(source: Source, schema: ZodType) {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      next(
        new ValidationError(
          result.error.issues.map((issue) => ({ path: issue.path.join('.'), message: issue.message })),
        ),
      );
      return;
    }
    req.validated = { ...req.validated, [source]: result.data };
    next();
  };
}

export function input<S extends ZodType>(req: Request, source: Source, _schema: S): z.infer<S> {
  return req.validated?.[source] as z.infer<S>;
}
