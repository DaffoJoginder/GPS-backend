import { describe, expect, it } from 'vitest';
import { haversineDistanceMeters, isWithinRadius } from './geo.util.js';

describe('haversineDistanceMeters', () => {
  it('returns ~0 for the same point', () => {
    expect(haversineDistanceMeters(28.7041, 77.1025, 28.7041, 77.1025)).toBeCloseTo(0, 3);
  });

  it('approximates a known distance (Delhi to Agra, ~180km great-circle)', () => {
    const d = haversineDistanceMeters(28.6139, 77.209, 27.1767, 78.0081);
    expect(d).toBeGreaterThan(170_000);
    expect(d).toBeLessThan(200_000);
  });
});

describe('isWithinRadius', () => {
  it('is inclusive at the boundary', () => {
    expect(isWithinRadius(100, 100)).toBe(true);
    expect(isWithinRadius(101, 100)).toBe(false);
  });
});
