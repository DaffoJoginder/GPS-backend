import { describe, expect, it } from 'vitest';
import { shouldGenerateTrip } from './trip-schedule.util.js';

const wednesday = new Date('2026-09-23T00:30:00'); // a Wednesday

describe('shouldGenerateTrip', () => {
  const base = {
    routeActive: true,
    daysOfWeek: [1, 2, 3, 4, 5],
    date: wednesday,
    isHoliday: false,
    vehicleInMaintenance: false,
  };

  it('generates for an active route on a scheduled day', () => {
    expect(shouldGenerateTrip(base)).toBe(true);
  });

  it('skips an inactive route', () => {
    expect(shouldGenerateTrip({ ...base, routeActive: false })).toBe(false);
  });

  it('skips a school holiday', () => {
    expect(shouldGenerateTrip({ ...base, isHoliday: true })).toBe(false);
  });

  it('skips a vehicle in maintenance', () => {
    expect(shouldGenerateTrip({ ...base, vehicleInMaintenance: true })).toBe(false);
  });

  it('skips a day not in the route schedule', () => {
    expect(shouldGenerateTrip({ ...base, daysOfWeek: [0, 6] })).toBe(false);
  });
});
