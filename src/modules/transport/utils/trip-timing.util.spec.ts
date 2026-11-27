import { describe, expect, it } from 'vitest';
import { delaySeconds, hasMissedStart, shouldAutoEndOnTimeout, shouldAutoStart } from './trip-timing.util.js';

describe('shouldAutoStart', () => {
  const plannedStart = new Date('2026-09-23T07:00:00Z');

  it('starts when moving within the 30-minute window before planned start', () => {
    const now = new Date('2026-09-23T06:45:00Z');
    expect(shouldAutoStart(plannedStart, now, 20)).toBe(true);
  });

  it('does not start if not yet moving', () => {
    const now = new Date('2026-09-23T06:45:00Z');
    expect(shouldAutoStart(plannedStart, now, 2)).toBe(false);
  });

  it('does not start more than 30 minutes early', () => {
    const now = new Date('2026-09-23T06:00:00Z');
    expect(shouldAutoStart(plannedStart, now, 20)).toBe(false);
  });
});

describe('shouldAutoEndOnTimeout', () => {
  it('ends 2 hours after planned end', () => {
    const plannedEnd = new Date('2026-09-23T08:00:00Z');
    expect(shouldAutoEndOnTimeout(plannedEnd, new Date('2026-09-23T09:59:00Z'))).toBe(false);
    expect(shouldAutoEndOnTimeout(plannedEnd, new Date('2026-09-23T10:00:00Z'))).toBe(true);
  });
});

describe('hasMissedStart', () => {
  const plannedStart = new Date('2026-09-23T07:00:00Z');

  it('flags MISSED 60 minutes after planned start if not begun', () => {
    expect(hasMissedStart(plannedStart, new Date('2026-09-23T07:59:00Z'), false)).toBe(false);
    expect(hasMissedStart(plannedStart, new Date('2026-09-23T08:00:00Z'), false)).toBe(true);
  });

  it('never flags a trip that already started', () => {
    expect(hasMissedStart(plannedStart, new Date('2026-09-23T09:00:00Z'), true)).toBe(false);
  });
});

describe('delaySeconds', () => {
  it('computes arrived - scheduled', () => {
    expect(delaySeconds(new Date('2026-09-23T07:00:00Z'), new Date('2026-09-23T07:02:30Z'))).toBe(150);
    expect(delaySeconds(new Date('2026-09-23T07:00:00Z'), new Date('2026-09-23T06:59:00Z'))).toBe(-60);
  });
});
