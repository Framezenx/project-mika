import type { Request, Response, NextFunction } from 'express';

interface Bucket {
  timestamps: number[];
}

export interface RateLimitCheckResult {
  allowed: boolean;
  used: number;
  limit: number;
  retryAfterSec: number;
}

/**
 * Sliding-window in-memory rate limiter keyed by user ID (when authenticated) or client IP.
 */
export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, Bucket>();

  constructor(
    private readonly windowMs: number,
    private readonly maxRequests: number
  ) {}

  check(key: string, now = Date.now()): RateLimitCheckResult {
    const cutoff = now - this.windowMs;
    const bucket = this.buckets.get(key) ?? { timestamps: [] };
    bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);

    if (bucket.timestamps.length >= this.maxRequests) {
      const oldest = bucket.timestamps[0] ?? now;
      const retryAfterSec = Math.max(1, Math.ceil((oldest + this.windowMs - now) / 1000));
      this.buckets.set(key, bucket);
      return {
        allowed: false,
        used: bucket.timestamps.length,
        limit: this.maxRequests,
        retryAfterSec
      };
    }

    bucket.timestamps.push(now);
    this.buckets.set(key, bucket);
    return {
      allowed: true,
      used: bucket.timestamps.length,
      limit: this.maxRequests,
      retryAfterSec: 0
    };
  }

  inspect(key: string, now = Date.now()): { used: number; limit: number } {
    const cutoff = now - this.windowMs;
    const bucket = this.buckets.get(key);
    const used = bucket ? bucket.timestamps.filter((t) => t > cutoff).length : 0;
    return { used, limit: this.maxRequests };
  }

  middleware(keyPrefix = 'global') {
    return (req: Request, res: Response, next: NextFunction): void => {
      const userId = (req as Request & { authUser?: { id: string } }).authUser?.id;
      const clientIp = req.ip || req.socket.remoteAddress || 'unknown';
      const key = `${keyPrefix}:${userId ?? clientIp}`;
      const result = this.check(key);

      res.setHeader('X-RateLimit-Limit', String(result.limit));
      res.setHeader('X-RateLimit-Remaining', String(Math.max(0, result.limit - result.used)));

      if (!result.allowed) {
        res.setHeader('Retry-After', String(result.retryAfterSec));
        res.status(429).json({
          error: {
            code: 'RATE_LIMIT_EXCEEDED',
            message: `Too many requests. Please wait ${result.retryAfterSec}s before trying again.`,
            retryAfterSec: result.retryAfterSec
          }
        });
        return;
      }

      next();
    };
  }
}
