import { describe, expect, it } from 'vitest';
import { assertValidGeofenceRadius } from './stop.util.js';

describe('assertValidGeofenceRadius', () => {
  it('accepts 10-2000 m inclusive', () => {
    expect(() => assertValidGeofenceRadius(10)).not.toThrow();
    expect(() => assertValidGeofenceRadius(2000)).not.toThrow();
    expect(() => assertValidGeofenceRadius(150)).not.toThrow();
  });

  it('rejects outside the range', () => {
    expect(() => assertValidGeofenceRadius(9)).toThrow();
    expect(() => assertValidGeofenceRadius(2001)).toThrow();
  });
});
