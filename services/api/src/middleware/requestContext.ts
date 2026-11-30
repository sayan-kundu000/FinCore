import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { logger } from '../config/logger.js';
import { metrics } from '../config/metrics.js';

declare global {
  namespace Express {
    interface Request {
      requestId: string;
      rawBody?: string;
    }
  }
}

export function requestContextMiddleware(req: Request, res: Response, next: NextFunction): void {
  const incomingId = req.header('x-request-id');
  const requestId = incomingId && incomingId.trim().length > 0 ? incomingId.trim() : crypto.randomUUID();
  req.requestId = requestId;
  res.setHeader('X-Request-Id', requestId);

  const started = Date.now();
  res.on('finish', () => {
    const durationMs = Date.now() - started;
    const routePath = req.route?.path ? `${req.baseUrl}${req.route.path}` : req.path;
    metrics.recordRequest(req.method, routePath, res.statusCode, durationMs);
    logger.info('HTTP request completed', {
      requestId,
      method: req.method,
      path: req.originalUrl,
      statusCode: res.statusCode,
      durationMs,
    });
  });

  next();
}
