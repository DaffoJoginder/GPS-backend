/** Registration numbers are normalised (uppercase, no spaces) before uniqueness checks. */
export function normalizeRegistrationNumber(raw: string): string {
  return raw.toUpperCase().replace(/\s+/g, '');
}
