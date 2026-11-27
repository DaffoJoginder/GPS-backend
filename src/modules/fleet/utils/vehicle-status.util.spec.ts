import { describe, expect, it } from 'vitest';
import { isAvailableForTripGeneration } from './vehicle-status.util.js';

describe('isAvailableForTripGeneration', () => {
  it('only ACTIVE vehicles are available', () => {
    expect(isAvailableForTripGeneration('ACTIVE')).toBe(true);
    expect(isAvailableForTripGeneration('MAINTENANCE')).toBe(false);
    expect(isAvailableForTripGeneration('INACTIVE')).toBe(false);
  });
});
