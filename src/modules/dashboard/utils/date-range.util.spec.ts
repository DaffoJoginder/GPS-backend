import { describe, expect, it } from 'vitest';
import { assertReportRange, isOnTime } from './date-range.util.js';

describe('assertReportRange', () => {
  it('allows a 92-day window', () => {
    expect(() => assertReportRange('2026-07-01', '2026-09-30')).not.toThrow();
  });

  it('rejects more than 92 days', () => {
    expect(() => assertReportRange('2026-06-30', '2026-09-30')).toThrow();
  });

  it('rejects an inverted range', () => {
    expect(() => assertReportRange('2026-09-24', '2026-09-01')).toThrow();
  });
});

describe('isOnTime', () => {
  it('counts delays of 5 minutes or less', () => {
    expect(isOnTime(300)).toBe(true);
    expect(isOnTime(-60)).toBe(true);
    expect(isOnTime(301)).toBe(false);
    expect(isOnTime(null)).toBe(false);
  });
});
