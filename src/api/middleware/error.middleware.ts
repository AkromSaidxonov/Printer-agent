import { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { createChildLogger } from '../../logger/logger';

const log = createChildLogger('ErrorMiddleware');

export interface ApiError extends Error {
  statusCode?: number;
  code?: string;
}

export function createApiError(message: string, statusCode = 500, code?: string): ApiError {
  const err = new Error(message) as ApiError;
  err.statusCode = statusCode;
  err.code = code;
  return err;
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorMiddleware(
  err: ApiError | ZodError | Error,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      error: 'Validation error',
      details: err.issues.map((i) => ({
        field: i.path.join('.'),
        message: i.message,
      })),
    });
    return;
  }

  const apiErr = err as ApiError;
  const statusCode = apiErr.statusCode ?? 500;

  if (statusCode >= 500) {
    log.error('Unhandled API error', {
      path: req.path,
      method: req.method,
      error: err.message,
      stack: err.stack,
    });
  } else {
    log.warn('API client error', {
      path: req.path,
      method: req.method,
      statusCode,
      error: err.message,
    });
  }

  res.status(statusCode).json({
    success: false,
    error: statusCode < 500 ? err.message : 'Internal server error',
    code: apiErr.code,
  });
}

export function notFoundMiddleware(req: Request, res: Response): void {
  res.status(404).json({
    success: false,
    error: `Route ${req.method} ${req.path} not found`,
  });
}
