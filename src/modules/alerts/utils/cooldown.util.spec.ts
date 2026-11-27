import { describe, expect, it } from 'vitest';
import { isWithinCooldown } from './cooldown.util.js';

describe('isWithinCooldown', () => {
  it('is not within cooldown when there is no prior alert', () => {
    expect(isWithinCooldown('OVERSPEED', null, new Date(), 300)).toBe(false);
  });

  it('is within cooldown shortly after the last alert', () => {
    const last = new Date('2026-09-23T07:00:00Z');
    const now = new Date('2026-09-23T07:02:00Z'); // 120s later, cooldown 300s
    expect(isWithinCooldown('OVERSPEED', last, now, 300)).toBe(true);
  });

  it('clears once the cooldown window has passed', () => {
    const last = new Date('2026-09-23T07:00:00Z');
    const now = new Date('2026-09-23T07:06:00Z'); // 360s later
    expect(isWithinCooldown('OVERSPEED', last, now, 300)).toBe(false);
  });

  it('SOS always bypasses cooldown', () => {
    const last = new Date();
    expect(isWithinCooldown('SOS', last, new Date(), 300)).toBe(false);
  });
});
