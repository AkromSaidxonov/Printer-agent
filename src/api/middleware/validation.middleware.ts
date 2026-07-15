import { Request, Response, NextFunction } from 'express';
import { ZodSchema, ZodError } from 'zod';

type RequestPart = 'body' | 'query' | 'params';

/**
 * Returns an Express middleware that validates req[part] against a Zod schema.
 * Replaces the original value with the parsed (coerced + stripped) result on success.
 * Passes a ZodError to next() on failure — caught by errorMiddleware.
 */
export function validate(schema: ZodSchema, part: RequestPart = 'body') {
  return (req: Request, _res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[part]);
    if (!result.success) {
      next(result.error);
      return;
    }
    (req as unknown as Record<string, unknown>)[part] = result.data;
    next();
  };
}
