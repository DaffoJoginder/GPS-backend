import { Injectable } from '@nestjs/common';
import argon2 from 'argon2';
import { AuthErrorCodes } from '../../../common/constants/error-codes.js';
import { PASSWORD_PATTERN } from '../../../common/constants/auth.constants.js';
import { AppError } from '../../../common/errors/app.error.js';

@Injectable()
export class PasswordService {
  hash(plain: string) {
    this.assertStrength(plain);
    return this.digest(plain);
  }

  /** Hash without the password-strength rule — used for OTP codes. */
  digest(plain: string) {
    return argon2.hash(plain, { type: argon2.argon2id });
  }

  verify(hash: string, plain: string) {
    return argon2.verify(hash, plain);
  }

  assertStrength(plain: string) {
    if (!PASSWORD_PATTERN.test(plain)) {
      throw AppError.badRequest(
        AuthErrorCodes.WEAK_PASSWORD,
        'Password must be at least 8 characters and contain letters and digits',
      );
    }
  }
}
