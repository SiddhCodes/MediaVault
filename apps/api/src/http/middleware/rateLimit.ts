import type { NextFunction, Request, Response } from 'express';
import type { CacheLockPort } from '../../ports/cacheLock.port.js';

export interface RateLimiterOptions {
  cacheLock: CacheLockPort;
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyFn?: (req: Request) => string;
}

export function extractClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim().length > 0) {
    return forwarded.split(',')[0]!.trim();
  }
  return req.ip || req.socket?.remoteAddress || 'unknown';
}

export function createRateLimiter(options: RateLimiterOptions) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    const identifier = options.keyFn ? options.keyFn(req) : extractClientIp(req);
    const key = `${options.keyPrefix}:${identifier}`;

    const result = await options.cacheLock.incrementRateLimit(
      key,
      options.windowMs,
      options.maxRequests,
    );

    res.setHeader('X-RateLimit-Limit', String(options.maxRequests));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSeconds));
      res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: 'Too many requests, please try again later',
          details: { retryAfterSeconds: result.retryAfterSeconds },
        },
      });
      return;
    }

    next();
  };
}
