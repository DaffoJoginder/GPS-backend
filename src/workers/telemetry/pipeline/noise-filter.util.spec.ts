import { describe, expect, it } from 'vitest';
import { checkNoise } from './noise-filter.util.js';

const base = { lat: 28.6139, lng: 77.209, satellites: 9, gpsValid: true };

describe('checkNoise', () => {
  it('passes a plausible consecutive fix', () => {
    const prev = { ...base, recordedAt: new Date('2026-09-23T07:00:00Z') };
    const curr = { ...base, lat: 28.615, lng: 77.211, recordedAt: new Date('2026-09-23T07:00:10Z') };
    expect(checkNoise(prev, curr).isNoise).toBe(false);
  });

  it('flags an invalid fix regardless of position', () => {
    const curr = { ...base, gpsValid: false, recordedAt: new Date() };
    expect(checkNoise(null, curr)).toEqual({ isNoise: true, reason: 'INVALID_FIX' });
  });

  it('flags fewer than 4 satellites', () => {
    const curr = { ...base, satellites: 3, recordedAt: new Date() };
    expect(checkNoise(null, curr)).toEqual({ isNoise: true, reason: 'LOW_SATELLITES' });
  });

  it('flags a >150 km/h implied jump (e.g. 400 km/h GPS jump)', () => {
    const prev = { ...base, recordedAt: new Date('2026-09-23T07:00:00Z') };
    // ~180km away 10s later implies ~64,800 km/h — an extreme jump.
    const curr = { ...base, lat: 30.2, lng: 78.0, recordedAt: new Date('2026-09-23T07:00:10Z') };
    expect(checkNoise(prev, curr)).toEqual({ isNoise: true, reason: 'JUMP' });
  });

  it('has no prior point to compare against on the very first fix', () => {
    const curr = { ...base, recordedAt: new Date() };
    expect(checkNoise(null, curr).isNoise).toBe(false);
  });
});
