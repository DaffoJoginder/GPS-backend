import { describe, expect, it } from 'vitest';
import { assertValidCoordinates } from './geo.util.js';

describe('assertValidCoordinates', () => {
  it('accepts valid lat/lng', () => {
    expect(() => assertValidCoordinates(28.7041, 77.1025)).not.toThrow();
    expect(() => assertValidCoordinates(-90, -180)).not.toThrow();
    expect(() => assertValidCoordinates(90, 180)).not.toThrow();
  });

  it('rejects out-of-range latitude or longitude', () => {
    expect(() => assertValidCoordinates(91, 0)).toThrow();
    expect(() => assertValidCoordinates(0, 181)).toThrow();
    expect(() => assertValidCoordinates(-91, 0)).toThrow();
  });
});
