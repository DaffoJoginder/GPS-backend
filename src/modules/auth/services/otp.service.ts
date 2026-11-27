import { Inject, Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import {
  OTP_LENGTH,
  OTP_MAX_ATTEMPTS,
  OTP_MAX_SENDS_PER_WINDOW,
  OTP_SEND_WINDOW_MINUTES,
  OTP_TTL_MINUTES,
} from '../../../common/constants/auth.constants.js';
import { AuthErrorCodes } from '../../../common/constants/error-codes.js';
import { OTP_RESEND_SECONDS } from '../../../common/constants/user.constants.js';
import { AppError } from '../../../common/errors/app.error.js';
import { RedisService } from '../../../common/redis/redis.service.js';
import { AUTH_STORE, type AuthStore } from '../persistence/auth.store.js';
import { PasswordService } from './password.service.js';

@Injectable()
export class OtpService {
  readonly maxAttempts = OTP_MAX_ATTEMPTS;
  readonly maxSends = OTP_MAX_SENDS_PER_WINDOW;
  readonly sendWindowMinutes = OTP_SEND_WINDOW_MINUTES;

  constructor(
    @Inject(AUTH_STORE) private readonly store: AuthStore,
    private readonly passwords: PasswordService,
    private readonly redis: RedisService,
  ) {}

  generateCode(): string {
    return randomInt(0, 10 ** OTP_LENGTH)
      .toString()
      .padStart(OTP_LENGTH, '0');
  }

  expiresAt(from = new Date()): Date {
    return new Date(from.getTime() + OTP_TTL_MINUTES * 60_000);
  }

  async assertSendAllowed(phone: string) {
    try {
      const sends = await this.redis.incrWithTtl(
        `auth:otp:send:${phone}`,
        OTP_SEND_WINDOW_MINUTES * 60,
      );
      if (sends > OTP_MAX_SENDS_PER_WINDOW) {
        const ttl = await this.redis.client.ttl(`auth:otp:send:${phone}`);
        throw AppError.tooManyRequests(AuthErrorCodes.OTP_SEND_LIMIT, 'Too many codes requested', {
          retryAfterSeconds: Math.max(ttl, 1),
        });
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
    }
  }

  async issue(phone: string): Promise<{ code: string; expiresInSeconds: number; resendAfterSeconds: number }> {
    const code = this.generateCode();
    await this.store.createOtpCode({
      phone,
      codeHash: await this.passwords.digest(code),
      expiresAt: this.expiresAt(),
    });
    return {
      code,
      expiresInSeconds: OTP_TTL_MINUTES * 60,
      resendAfterSeconds: OTP_RESEND_SECONDS,
    };
  }

  async verify(phone: string, code: string) {
    const row = await this.store.findLatestLiveOtp(phone);

    if (!row) {
      throw AppError.badRequest(AuthErrorCodes.OTP_EXPIRED, 'This code has expired');
    }

    if (row.attempts >= OTP_MAX_ATTEMPTS) {
      throw AppError.tooManyRequests(
        AuthErrorCodes.OTP_ATTEMPTS_EXCEEDED,
        'Too many attempts. Request a new code.',
      );
    }

    const ok = await this.passwords.verify(row.codeHash, code);
    const attempts = row.attempts + 1;
    if (!ok) {
      await this.store.recordOtpAttempt(row.id, attempts);
      if (attempts >= OTP_MAX_ATTEMPTS) {
        throw AppError.tooManyRequests(
          AuthErrorCodes.OTP_ATTEMPTS_EXCEEDED,
          'Too many attempts. Request a new code.',
        );
      }
      throw AppError.badRequest(AuthErrorCodes.OTP_INVALID, 'Incorrect code', {
        attemptsLeft: OTP_MAX_ATTEMPTS - attempts,
      });
    }

    await this.store.consumeOtpCode(row.id, attempts);
  }
}
