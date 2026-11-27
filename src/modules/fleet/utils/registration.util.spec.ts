import { describe, expect, it } from 'vitest';
import { normalizeRegistrationNumber } from './registration.util.js';

describe('normalizeRegistrationNumber', () => {
  it('uppercases and strips spaces', () => {
    expect(normalizeRegistrationNumber('dl 1p c 1234')).toBe('DL1PC1234');
    expect(normalizeRegistrationNumber('DL1PC1234')).toBe('DL1PC1234');
  });
});
