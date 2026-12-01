import type { Knex } from "knex";
import type { NextFunction, Request, Response } from "express";
import { sha256 } from "../crypto/index.js";
import { HttpError } from "../http/index.js";
import { MessageKey } from "../../i18n/message-keys.js";
import { RateLimitRepository } from "./rate-limit.repository.js";

export interface WindowLimit {
  /** Hits allowed per window; the next one is refused. */
  limit: number;
  windowSeconds: number;
}

export interface HitResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

/**
 * Postgres-backed counters (rate_limits). There is no in-memory or optional
 * store behind this, so a limit can't silently fail open: if the database is
 * down, the request fails with it. Bucket names are hashed before storage.
 */
export class RateLimiter {
  private readonly repo: RateLimitRepository;

  constructor(db: Knex) {
    this.repo = new RateLimitRepository(db);
  }

  private static key(bucket: string): string {
    return sha256(bucket);
  }

  /** Counts one hit against `bucket`; `allowed` is false once over the limit. */
  async hit(
    bucket: string,
    { limit, windowSeconds }: WindowLimit,
  ): Promise<HitResult> {
    const row = await this.repo.increment(
      RateLimiter.key(bucket),
      windowSeconds,
    );
    const windowEnds = row.window_started_at.getTime() + windowSeconds * 1000;
    return {
      allowed: row.count <= limit,
      count: row.count,
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((windowEnds - Date.now()) / 1000),
      ),
    };
  }

  /** Seconds left on a lock placed by `recordFailure`, or 0 when not locked. */
  async lockedFor(bucket: string): Promise<number> {
    const row = await this.repo.find(RateLimiter.key(bucket));
    if (!row?.locked_until) {
      return 0;
    }
    const left = Math.ceil((row.locked_until.getTime() - Date.now()) / 1000);
    return left > 0 ? left : 0;
  }

  /** Lockout: counts a failure and, at `maxFailures` within the window, locks the bucket for `lockSeconds`. */
  async recordFailure(
    bucket: string,
    opts: { maxFailures: number; windowSeconds: number; lockSeconds: number },
  ): Promise<void> {
    const key = RateLimiter.key(bucket);
    const row = await this.repo.increment(key, opts.windowSeconds);
    if (row.count >= opts.maxFailures) {
      await this.repo.lock(key, opts.lockSeconds);
    }
  }

  async reset(bucket: string): Promise<void> {
    await this.repo.remove(RateLimiter.key(bucket));
  }
}

/**
 * Per-client-IP throttle for a route (`name` keeps routes apart). Behind a
 * proxy set TRUST_PROXY so req.ip is the client, not the load balancer.
 */
export function createRateLimitMiddleware(
  limiter: RateLimiter,
  name: string,
  limit: WindowLimit,
) {
  return async function rateLimit(
    req: Request,
    _res: Response,
    next: NextFunction,
  ): Promise<void> {
    const result = await limiter.hit(
      `ip:${name}:${req.ip ?? "unknown"}`,
      limit,
    );
    if (!result.allowed) {
      throw new HttpError(429, MessageKey.HTTP_TOO_MANY_REQUESTS, {
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    next();
  };
}
