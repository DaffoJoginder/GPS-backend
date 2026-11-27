import { Injectable, Logger } from '@nestjs/common';
import {
  LOCKOUT_DURATION_MINUTES,
  LOCKOUT_MAX_ATTEMPTS,
  LOCKOUT_WINDOW_MINUTES,
} from '../../../common/constants/auth.constants.js';
import { AuthErrorCodes } from '../../../common/constants/error-codes.js';
import { AppError } from '../../../common/errors/app.error.js';
import { RedisService } from '../../../common/redis/redis.service.js';

@Injectable()
export class LockoutService {
  private readonly logger = new Logger(LockoutService.name);

  constructor(private readonly redis: RedisService) {}

  async assertNotLocked(bucket: string) {
    try {
      const ttl = await this.redis.client.ttl(this.lockKey(bucket));
      if (ttl > 0) {
        throw AppError.locked(AuthErrorCodes.ACCOUNT_LOCKED, 'Too many failed attempts', {
          retryAfterSeconds: ttl,
        });
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      this.logger.warn(`Lockout check skipped: ${(error as Error).message}`);
    }
  }

  async recordFailure(bucket: string) {
    try {
      const fails = await this.redis.incrWithTtl(
        this.failKey(bucket),
        LOCKOUT_WINDOW_MINUTES * 60,
      );
      // The 5th failure sets the lock; the *next* attempt returns ACCOUNT_LOCKED.
      if (fails >= LOCKOUT_MAX_ATTEMPTS) {
        await this.redis.client.set(
          this.lockKey(bucket),
          '1',
          'EX',
          LOCKOUT_DURATION_MINUTES * 60,
        );
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      this.logger.warn(`Lockout increment skipped: ${(error as Error).message}`);
    }
  }

  async clear(bucket: string) {
    try {
      await this.redis.client.del(this.failKey(bucket), this.lockKey(bucket));
    } catch (error) {
      this.logger.warn(`Lockout clear skipped: ${(error as Error).message}`);
    }
  }

  private failKey(bucket: string) {
    return `auth:fail:${bucket}`;
  }

  private lockKey(bucket: string) {
    return `auth:lock:${bucket}`;
  }
}
