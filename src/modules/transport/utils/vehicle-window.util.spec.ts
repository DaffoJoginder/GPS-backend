import { describe, expect, it } from 'vitest';
import { assertNoVehicleWindowOverlap } from './vehicle-window.util.js';

describe('assertNoVehicleWindowOverlap', () => {
  const morning = { daysOfWeek: [1, 2, 3, 4, 5], startTime: '07:00', endTime: '08:30' };

  it('allows a non-overlapping window on the same days', () => {
    const afternoon = { daysOfWeek: [1, 2, 3, 4, 5], startTime: '14:00', endTime: '15:30' };
    expect(() => assertNoVehicleWindowOverlap(afternoon, [morning])).not.toThrow();
  });

  it('allows an overlapping time on different days', () => {
    const weekend = { daysOfWeek: [0, 6], startTime: '07:00', endTime: '08:30' };
    expect(() => assertNoVehicleWindowOverlap(weekend, [morning])).not.toThrow();
  });

  it('rejects an overlapping window on a shared day', () => {
    const clash = { daysOfWeek: [3], startTime: '08:00', endTime: '09:00' };
    expect(() => assertNoVehicleWindowOverlap(clash, [morning])).toThrow(/overlapping/i);
  });
});
