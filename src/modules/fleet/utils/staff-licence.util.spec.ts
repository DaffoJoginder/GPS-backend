import { describe, expect, it } from 'vitest';
import { isLicenceExpired } from './staff-licence.util.js';

describe('isLicenceExpired', () => {
  const asOf = new Date('2026-09-23T00:00:00Z');

  it('flags a past expiry date', () => {
    expect(isLicenceExpired('2026-01-01', asOf)).toBe(true);
  });

  it('does not flag a future expiry date', () => {
    expect(isLicenceExpired('2027-01-01', asOf)).toBe(false);
  });
});
