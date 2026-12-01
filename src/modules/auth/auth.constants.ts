import type { WindowLimit } from "../../core/rate-limit/index.js";

/** Name of the httpOnly refresh-token cookie, sent only to /api/auth/*. */
export const REFRESH_COOKIE = "refresh_token";
export const REFRESH_COOKIE_PATH = "/api/auth";

/** 5 wrong passwords for one org + identifier within 15 minutes locks it for 15 minutes. */
export const LOGIN_LOCKOUT = {
  maxFailures: 5,
  windowSeconds: 15 * 60,
  lockSeconds: 15 * 60,
};

/** Per-client-IP throttles on the public endpoints. */
export const LOGIN_IP_LIMIT: WindowLimit = { limit: 30, windowSeconds: 60 };
export const OTP_IP_LIMIT: WindowLimit = { limit: 20, windowSeconds: 60 };
export const TOKEN_IP_LIMIT: WindowLimit = { limit: 20, windowSeconds: 60 };
export const REFRESH_IP_LIMIT: WindowLimit = { limit: 60, windowSeconds: 60 };

/** Per phone (within an org): 3 codes per 15 minutes, at most one a minute. */
export const OTP_SEND_LIMIT: WindowLimit = { limit: 3, windowSeconds: 15 * 60 };
export const OTP_RESEND_LIMIT: WindowLimit = { limit: 1, windowSeconds: 60 };

/** Per identifier (within an org): 3 reset links per 15 minutes. */
export const RESET_REQUEST_LIMIT: WindowLimit = {
  limit: 3,
  windowSeconds: 15 * 60,
};

export const OTP_LENGTH = 6;

/** At least 8 characters with a letter and a digit (the old PASSWORD_PATTERN). */
export const PASSWORD_PATTERN = /^(?=.*[A-Za-z])(?=.*\d).{8,128}$/;

export function isStrongPassword(password: string): boolean {
  return PASSWORD_PATTERN.test(password);
}
