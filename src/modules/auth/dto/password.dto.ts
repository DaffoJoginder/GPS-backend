import { IsOptional, IsString, Matches } from 'class-validator';
import { PASSWORD_PATTERN } from '../../../common/constants/auth.constants.js';

export class ForgotPasswordDto {
  /** Email or phone. */
  @IsString()
  identifier!: string;

  @IsOptional() @IsString()
  orgSlug?: string;
}

export class ResetPasswordDto {
  @IsString()
  token!: string;

  @Matches(PASSWORD_PATTERN, {
    message: 'password must be at least 8 characters and contain letters and digits',
  })
  password!: string;
}

export class AcceptInviteDto {
  @IsString()
  token!: string;

  @Matches(PASSWORD_PATTERN, {
    message: 'password must be at least 8 characters and contain letters and digits',
  })
  password!: string;
}
