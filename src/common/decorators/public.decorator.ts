import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC_KEY = 'isPublic';

/** Opt an endpoint out of JwtAuthGuard (login, OTP request, password reset...). */
export const Public = () => SetMetadata(IS_PUBLIC_KEY, true);
