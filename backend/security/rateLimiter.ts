import type { NextFunction, Request, Response } from 'express';

interface WindowEntry {
  count: number;
  resetAtMs: number;
}

export class SlidingWindowRateLimiter {
  private readonly buckets = new Map<string, WindowEntry>();
  private readonly maxRequests: number;
  private readonly windowMs: number;

  constructor(maxRequests: number, windowMs = 60_000) {
    this.maxRequests = maxRequests;
    this.windowMs = windowMs;
  }

  public check(key: string, nowMs = Date.now()): { allowed: boolean; remaining: number; retryAfterSec: number } {
    const existing = this.buckets.get(key);
    if (!existing || nowMs >= existing.resetAtMs) {
      this.buckets.set(key, { count: 1, resetAtMs: nowMs + this.windowMs });
      return { allowed: true, remaining: Math.max(0, this.maxRequests - 1), retryAfterSec: 0 };
    }

    if (existing.count >= this.maxRequests) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAtMs - nowMs) / 1000));
      return { allowed: false, remaining: 0, retryAfterSec };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - existing.count),
      retryAfterSec: 0,
    };
  }
}

export function createRateLimitMiddleware(maxRequestsPerMin: number) {
  const limiter = new SlidingWindowRateLimiter(maxRequestsPerMin, 60_000);

  return (req: Request, res: Response, next: NextFunction): void => {
    const authUid = (req as Request & { authUser?: { uid: string } }).authUser?.uid;
    const key = authUid ? `uid:${authUid}` : `ip:${req.ip || 'unknown'}`;
    const result = limiter.check(key);

    res.setHeader('X-RateLimit-Limit', String(maxRequestsPerMin));
    res.setHeader('X-RateLimit-Remaining', String(result.remaining));

    if (!result.allowed) {
      res.setHeader('Retry-After', String(result.retryAfterSec));
      res.status(429).json({
        error: 'Rate limit exceeded. Please wait before submitting additional forensic requests.',
      });
      return;
    }

    next();
  };
}
