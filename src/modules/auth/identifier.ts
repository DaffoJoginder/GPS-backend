/** E.164: "+" then 8–15 digits, no leading zero. */
export const PHONE_E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Country code added to an Indian mobile number typed without one. */
export const DEFAULT_COUNTRY_CODE = "91";
/** An Indian mobile number: 10 digits starting 6–9. */
const INDIAN_MOBILE = /^[6-9]\d{9}$/;

/**
 * Drops spaces, dots, dashes and brackets, then completes Indian mobile
 * numbers typed without "+": "98123 45678", "098123-45678" and
 * "919812345678" all become "+919812345678", and "00" becomes "+".
 * Anything else is returned as typed, so the E.164 check rejects it.
 */
export function normalizePhone(value: string): string {
  const compact = value.trim().replace(/[\s().-]/g, "");
  if (compact.startsWith("+")) return compact;
  if (compact.startsWith("00")) return `+${compact.slice(2)}`;
  const local = compact.startsWith("0")
    ? compact.slice(1)
    : compact.length === 12 && compact.startsWith(DEFAULT_COUNTRY_CODE)
      ? compact.slice(DEFAULT_COUNTRY_CODE.length)
      : compact;
  return INDIAN_MOBILE.test(local)
    ? `+${DEFAULT_COUNTRY_CODE}${local}`
    : compact;
}

export type Identifier =
  { kind: "email"; value: string } | { kind: "phone"; value: string };

/** An email (anything with "@") or an E.164 phone; null when it is neither. */
export function parseIdentifier(raw: string): Identifier | null {
  if (raw.includes("@")) {
    const value = normalizeEmail(raw);
    return EMAIL.test(value) ? { kind: "email", value } : null;
  }
  const value = normalizePhone(raw);
  return PHONE_E164.test(value) ? { kind: "phone", value } : null;
}
