/** TTLs and limits from the module 01 business rules. */
export const ACCESS_TOKEN_TTL = '15m';
export const REFRESH_TOKEN_TTL_STAFF = '7d';
export const REFRESH_TOKEN_TTL_PARENT = '30d';

export const TOKEN_AUDIENCE = {
  TENANT: 'tenant',
  PLATFORM: 'platform',
} as const;
export type TokenAudience = (typeof TOKEN_AUDIENCE)[keyof typeof TOKEN_AUDIENCE];

export const COOKIE_ACCESS_TOKEN = 'access_token';
export const COOKIE_REFRESH_TOKEN = 'refresh_token';

export const LOCKOUT_MAX_ATTEMPTS = 5;
export const LOCKOUT_WINDOW_MINUTES = 15;
export const LOCKOUT_DURATION_MINUTES = 15;

export const OTP_LENGTH = 6;
export const OTP_TTL_MINUTES = 5;
export const OTP_MAX_ATTEMPTS = 3;
export const OTP_MAX_SENDS_PER_WINDOW = 3;
export const OTP_SEND_WINDOW_MINUTES = 15;

export const PASSWORD_MIN_LENGTH = 8;
/** At least one letter and one digit. */
export const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).{8,}$/;

export const LOGIN_RATE_LIMIT_PER_MINUTE = 10;
