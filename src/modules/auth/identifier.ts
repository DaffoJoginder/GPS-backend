/** E.164: "+" then 8–15 digits, no leading zero. */
export const PHONE_E164 = /^\+[1-9]\d{7,14}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

/** Drops spaces, dashes and brackets ("+91 98123-45678" → "+919812345678"); doesn't guess a country code. */
export function normalizePhone(value: string): string {
  return value.trim().replace(/[\s()-]/g, "");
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
