import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../config/logger.js';

export function sendSuccess<T>(
  req: Request,
  res: Response,
  data: T,
  statusCode = 200,
  extraMeta: Record<string, unknown> = {}
): void {
  res.status(statusCode).json({
    success: true,
    data,
    error: null,
    meta: {
      requestId: req.requestId,
      timestamp: new Date().toISOString(),
      ...extraMeta,
    },
  });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
  const requestId = req.requestId ?? 'unknown';

  if (err instanceof ZodError) {
    res.status(400).json({
      success: false,
      data: null,
      error: {
        code: 'ERR_VALIDATION',
        message: 'Input validation failed',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
      meta: { requestId, timestamp: new Date().toISOString() },
    });
    return;
  }

  if (err instanceof AppError) {
    res.status(err.statusCode).json({
      success: false,
      data: null,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details ? { details: err.details } : {}),
      },
      meta: { requestId, timestamp: new Date().toISOString() },
    });
    return;
  }

  const pgErr = err as { code?: string; message?: string };
  const pgMsg = pgErr?.message ?? '';
  if (pgErr?.code === '23505') {
    res.status(409).json({
      success: false,
      data: null,
      error: {
        code: 'ERR_DUPLICATE_RESOURCE',
        message: 'A record with this unique identifier already exists',
      },
      meta: { requestId, timestamp: new Date().toISOString() },
    });
    return;
  }
  if (pgErr?.code === '23514' || pgMsg.includes('invariant violation')) {
    res.status(422).json({
      success: false,
      data: null,
      error: {
        code: 'ERR_LEDGER_INVARIANT',
        message: pgMsg.includes('immutable')
          ? 'Ledger and audit records are immutable'
          : pgMsg.includes('unbalanced')
            ? 'Double-entry transaction entries must balance'
            : 'Database integrity constraint violated',
      },
      meta: { requestId, timestamp: new Date().toISOString() },
    });
    return;
  }

  logger.error('Unhandled server error', {
    requestId,
    errorMessage: err instanceof Error ? err.message : String(err),
  });

  // Never expose stack traces or internal credentials to end users
  res.status(500).json({
    success: false,
    data: null,
    error: {
      code: 'ERR_INTERNAL_SERVER',
      message: 'An unexpected error occurred. Quote your request ID to support if this persists.',
    },
    meta: { requestId, timestamp: new Date().toISOString() },
  });
}
